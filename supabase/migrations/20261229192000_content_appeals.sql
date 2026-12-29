/*
  Authors can appeal a hidden post, comment, review, or verdict once.
  The reason is 1–500 characters. Appeal inserts share the write-rate
  lock and stop at 5 an hour.

  Moderators list open appeals with the item preview, report count, and
  report history. History omits reporter ids. Uphold keeps the item
  hidden. Restore unhides it. Each decision notifies the author and
  writes the action log.
*/

CREATE TABLE IF NOT EXISTS public.content_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'review')),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'upheld', 'restored')),
  decision_note TEXT,
  decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT content_appeals_reason_len CHECK (char_length(reason) BETWEEN 1 AND 500),
  CONSTRAINT content_appeals_note_len CHECK (decision_note IS NULL OR char_length(decision_note) <= 500),
  CONSTRAINT content_appeals_one_per_item UNIQUE (author_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS content_appeals_status_idx
  ON public.content_appeals (status, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS content_appeals_author_idx
  ON public.content_appeals (author_id, created_at DESC);

ALTER TABLE public.content_appeals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authors can read own appeals"
  ON public.content_appeals FOR SELECT
  TO authenticated
  USING (auth.uid() = author_id);

REVOKE ALL ON TABLE public.content_appeals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.content_appeals TO authenticated;
GRANT ALL ON TABLE public.content_appeals TO service_role;

DO $$
DECLARE
  cname text;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.write_events'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.write_events DROP CONSTRAINT %I', cname);
  END LOOP;
END $$;

ALTER TABLE public.write_events
  ADD CONSTRAINT write_events_kind_check
  CHECK (kind IN ('post', 'comment', 'like', 'follow', 'report', 'rating', 'verdict', 'appeal'));

CREATE OR REPLACE FUNCTION public.enforce_write_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  recent INT;
  cap INT;
  actor UUID;
  write_kind TEXT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'posts' THEN
    actor := NEW.user_id;
    IF NEW.verdict IS NOT NULL THEN
      write_kind := 'verdict';
      cap := 20;
    ELSE
      write_kind := 'post';
      cap := 10;
    END IF;
  ELSIF TG_TABLE_NAME = 'post_comments' THEN
    actor := NEW.user_id;
    write_kind := 'comment';
    cap := 30;
  ELSIF TG_TABLE_NAME = 'post_likes' THEN
    actor := NEW.user_id;
    write_kind := 'like';
    cap := 60;
  ELSIF TG_TABLE_NAME = 'user_follows' THEN
    actor := NEW.follower_id;
    write_kind := 'follow';
    cap := 30;
  ELSIF TG_TABLE_NAME = 'content_reports' THEN
    actor := NEW.reporter_id;
    write_kind := 'report';
    cap := 20;
  ELSIF TG_TABLE_NAME = 'meal_ratings' THEN
    actor := NEW.user_id;
    write_kind := 'rating';
    cap := 30;
  ELSIF TG_TABLE_NAME = 'content_appeals' THEN
    actor := NEW.author_id;
    write_kind := 'appeal';
    cap := 5;
  ELSE
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(actor::text),
    pg_catalog.hashtext(write_kind)
  );

  DELETE FROM public.write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at <= now() - interval '1 hour';

  SELECT count(*) INTO recent
  FROM public.write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at > now() - interval '1 hour';

  IF recent >= cap THEN
    RAISE EXCEPTION 'Too many writes. Try again later.';
  END IF;

  INSERT INTO public.write_events (user_id, kind) VALUES (actor, write_kind);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_write_rate_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_write_rate_limit() TO service_role;

CREATE OR REPLACE FUNCTION public.normalize_content_appeal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  owner UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  NEW.author_id := auth.uid();
  NEW.status := 'open';
  NEW.decision_note := NULL;
  NEW.decided_by := NULL;
  NEW.decided_at := NULL;
  NEW.reason := btrim(COALESCE(NEW.reason, ''));
  IF NEW.reason = '' THEN
    RAISE EXCEPTION 'Appeal reason is required';
  END IF;
  IF char_length(NEW.reason) > 500 THEN
    RAISE EXCEPTION 'Appeal reason is too long';
  END IF;
  IF NEW.target_type NOT IN ('post', 'comment', 'review') THEN
    RAISE EXCEPTION 'Unknown report target';
  END IF;

  owner := public.content_target_owner(NEW.target_type, NEW.target_id);
  IF owner IS NULL THEN
    RAISE EXCEPTION 'Report target not found';
  END IF;
  IF owner IS DISTINCT FROM NEW.author_id THEN
    RAISE EXCEPTION 'You can only appeal your own content';
  END IF;
  IF NOT public.content_target_is_hidden(NEW.target_type, NEW.target_id) THEN
    RAISE EXCEPTION 'Only hidden content can be appealed';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_content_appeal ON public.content_appeals;
CREATE TRIGGER normalize_content_appeal
  BEFORE INSERT ON public.content_appeals
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_content_appeal();

DROP TRIGGER IF EXISTS rate_limit_content_appeal ON public.content_appeals;
CREATE TRIGGER rate_limit_content_appeal
  BEFORE INSERT ON public.content_appeals
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

REVOKE ALL ON FUNCTION public.normalize_content_appeal() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_content_appeal() TO service_role;

CREATE OR REPLACE FUNCTION public.lock_content_appeal_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Account deletion cascades. Clients have no DELETE grant.
    RETURN OLD;
  END IF;

  -- Account deletion sets decided_by to null.
  IF NEW.id = OLD.id
     AND NEW.author_id = OLD.author_id
     AND NEW.target_type = OLD.target_type
     AND NEW.target_id = OLD.target_id
     AND NEW.reason = OLD.reason
     AND NEW.status = OLD.status
     AND NEW.decision_note IS NOT DISTINCT FROM OLD.decision_note
     AND NEW.decided_at IS NOT DISTINCT FROM OLD.decided_at
     AND NEW.created_at = OLD.created_at
     AND NEW.decided_by IS NULL
     AND OLD.decided_by IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF current_setting('app.appeal_decision', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Appeals cannot be edited';
  END IF;

  NEW.id := OLD.id;
  NEW.author_id := OLD.author_id;
  NEW.target_type := OLD.target_type;
  NEW.target_id := OLD.target_id;
  NEW.reason := OLD.reason;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lock_content_appeal_update ON public.content_appeals;
CREATE TRIGGER lock_content_appeal_update
  BEFORE UPDATE OR DELETE ON public.content_appeals
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_content_appeal_update();

REVOKE ALL ON FUNCTION public.lock_content_appeal_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_content_appeal_update() TO service_role;

CREATE OR REPLACE FUNCTION public.submit_content_appeal(
  p_target_type TEXT,
  p_target_id UUID,
  p_reason TEXT
)
RETURNS public.content_appeals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  saved public.content_appeals;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  INSERT INTO public.content_appeals (author_id, target_type, target_id, reason)
  VALUES (auth.uid(), p_target_type, p_target_id, p_reason)
  RETURNING * INTO saved;

  RETURN saved;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_content_appeal(TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_content_appeal(TEXT, UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.content_target_preview(
  p_target_type TEXT,
  p_target_id UUID
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  preview TEXT;
BEGIN
  IF p_target_type = 'post' THEN
    SELECT COALESCE(
      CASE
        WHEN p.verdict IS NOT NULL THEN
          CASE WHEN p.verdict = 'go' THEN 'Go' ELSE 'Avoid' END
          || COALESCE(' · ' || p.restaurant_name, '')
          || COALESCE(' — ' || p.caption, '')
        ELSE COALESCE(p.caption, 'Shared a score')
      END,
      'Shared a score'
    )
    INTO preview
    FROM public.posts p
    WHERE p.id = p_target_id;
  ELSIF p_target_type = 'comment' THEN
    SELECT c.body INTO preview FROM public.post_comments c WHERE c.id = p_target_id;
  ELSIF p_target_type = 'review' THEN
    SELECT COALESCE(NULLIF(v.body, ''), v.restaurant_name)
    INTO preview
    FROM public.restaurant_reviews v
    WHERE v.id = p_target_id;
  END IF;
  RETURN preview;
END;
$$;

REVOKE ALL ON FUNCTION public.content_target_preview(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_target_preview(TEXT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.list_open_content_appeals(
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  author_id UUID,
  target_type TEXT,
  target_id UUID,
  reason TEXT,
  created_at TIMESTAMPTZ,
  preview TEXT,
  report_count INTEGER,
  reports JSONB,
  hidden BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  PERFORM public.require_moderator();

  RETURN QUERY
  SELECT
    a.id,
    a.author_id,
    a.target_type,
    a.target_id,
    a.reason,
    a.created_at,
    public.content_target_preview(a.target_type, a.target_id),
    (
      SELECT COUNT(*)::integer
      FROM public.content_reports r
      WHERE r.target_type = a.target_type
        AND r.target_id = a.target_id
    ),
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'reason', r.reason,
            'note', r.note,
            'status', r.status,
            'created_at', r.created_at
          )
          ORDER BY r.created_at DESC
        )
        FROM public.content_reports r
        WHERE r.target_type = a.target_type
          AND r.target_id = a.target_id
      ),
      '[]'::jsonb
    ),
    public.content_target_is_hidden(a.target_type, a.target_id)
  FROM public.content_appeals a
  WHERE a.status = 'open'
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_open_content_appeals(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_open_content_appeals(INTEGER, INTEGER) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.notify_appeal_decision(
  p_author UUID,
  p_actor UUID,
  p_target_type TEXT,
  p_target_id UUID,
  p_restored BOOLEAN,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  notice_kind TEXT;
  notice_body TEXT;
  subject TEXT;
  post_ref UUID;
BEGIN
  IF p_author IS NULL THEN
    RETURN;
  END IF;
  IF p_actor IS NOT NULL AND public.users_block_each_other(p_author, p_actor) THEN
    RETURN;
  END IF;

  notice_kind := CASE WHEN p_restored THEN 'appeal_restored' ELSE 'appeal_upheld' END;
  subject := public.content_author_notice_body(p_target_type, p_target_id, true, 'other');
  subject := regexp_replace(COALESCE(subject, 'Your content was hidden for other. You can appeal.'), ' was hidden for .*$', '');

  IF p_restored THEN
    notice_body := subject || ' is visible again after your appeal.';
  ELSE
    notice_body := subject || ' stays hidden after your appeal.';
  END IF;
  IF p_note IS NOT NULL AND btrim(p_note) <> '' THEN
    notice_body := notice_body || ' Note: ' || left(btrim(p_note), 180);
  END IF;
  notice_body := left(notice_body, 280);

  post_ref := CASE WHEN p_target_type = 'post' THEN p_target_id ELSE NULL END;

  INSERT INTO public.notifications (
    user_id, actor_id, kind, post_id, body, target_type, target_id, reason
  ) VALUES (
    p_author,
    COALESCE(p_actor, p_author),
    notice_kind,
    post_ref,
    notice_body,
    p_target_type,
    p_target_id,
    NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.notify_appeal_decision(UUID, UUID, TEXT, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_appeal_decision(UUID, UUID, TEXT, UUID, BOOLEAN, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.decide_content_appeal(
  p_appeal_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  appeal public.content_appeals;
  note TEXT;
BEGIN
  PERFORM public.require_moderator();

  IF p_decision IS DISTINCT FROM 'upheld' AND p_decision IS DISTINCT FROM 'restored' THEN
    RAISE EXCEPTION 'Unknown appeal decision';
  END IF;

  SELECT * INTO appeal
  FROM public.content_appeals
  WHERE id = p_appeal_id
  FOR UPDATE;

  IF appeal.id IS NULL THEN
    RAISE EXCEPTION 'Appeal not found';
  END IF;
  IF appeal.status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'Appeal already decided';
  END IF;

  note := NULLIF(btrim(COALESCE(p_note, '')), '');
  IF note IS NOT NULL AND char_length(note) > 500 THEN
    RAISE EXCEPTION 'Note is too long';
  END IF;

  PERFORM set_config('app.appeal_decision', 'on', true);

  UPDATE public.content_appeals
  SET
    status = p_decision,
    decision_note = note,
    decided_by = auth.uid(),
    decided_at = now()
  WHERE id = appeal.id;

  IF p_decision = 'restored' THEN
    PERFORM public.set_content_hidden(appeal.target_type, appeal.target_id, false);
  END IF;

  PERFORM public.record_moderation_action(
    auth.uid(),
    CASE WHEN p_decision = 'restored' THEN 'appeal_restore' ELSE 'appeal_uphold' END,
    'appeal',
    appeal.id,
    COALESCE(note, appeal.reason)
  );

  PERFORM public.notify_appeal_decision(
    appeal.author_id,
    auth.uid(),
    appeal.target_type,
    appeal.target_id,
    p_decision = 'restored',
    note
  );

  PERFORM set_config('app.appeal_decision', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.decide_content_appeal(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decide_content_appeal(UUID, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_own_content_appeals()
RETURNS SETOF public.content_appeals
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT *
  FROM public.content_appeals
  WHERE author_id = auth.uid()
  ORDER BY created_at DESC, id DESC;
$$;

REVOKE ALL ON FUNCTION public.list_own_content_appeals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_own_content_appeals() TO authenticated, service_role;
