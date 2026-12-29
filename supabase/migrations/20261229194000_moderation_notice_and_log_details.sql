/*
  Hide notices and the action log, follow-ups.

  A moderator hide with no reports used to say "was hidden for other".
  That case now says the item was hidden by a moderator. Every report
  reason has a plain label.

  list_moderation_actions also returns the actor display name, a short
  target excerpt, and enough ids for a moderator to open the item when
  it still exists.
*/

CREATE OR REPLACE FUNCTION public.content_reason_label(p_reason TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE p_reason
    WHEN 'spam' THEN 'spam'
    WHEN 'harassment' THEN 'harassment'
    WHEN 'inappropriate' THEN 'inappropriate content'
    WHEN 'false_info' THEN 'false info'
    WHEN 'other' THEN 'another reason'
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION public.content_reason_label(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_reason_label(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.content_report_reason_for(
  p_target_type TEXT,
  p_target_id UUID
)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT r.reason
  FROM public.content_reports r
  WHERE r.target_type = p_target_type
    AND r.target_id = p_target_id
  GROUP BY r.reason
  ORDER BY COUNT(*) DESC, MAX(r.created_at) DESC, r.reason
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.content_report_reason_for(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_report_reason_for(TEXT, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.content_author_notice_body(
  p_target_type TEXT,
  p_target_id UUID,
  p_hidden BOOLEAN,
  p_reason TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  subject TEXT;
  place TEXT;
  verdict_kind TEXT;
  reason_label TEXT := public.content_reason_label(p_reason);
BEGIN
  IF p_target_type = 'review' THEN
    SELECT restaurant_name INTO place
    FROM public.restaurant_reviews
    WHERE id = p_target_id;
    subject := CASE
      WHEN place IS NULL OR btrim(place) = '' THEN 'Your review'
      ELSE 'Your review of ' || place
    END;
  ELSIF p_target_type = 'comment' THEN
    subject := 'Your comment';
  ELSIF p_target_type = 'post' THEN
    SELECT verdict, restaurant_name INTO verdict_kind, place
    FROM public.posts
    WHERE id = p_target_id;
    IF verdict_kind = 'go' THEN
      subject := CASE
        WHEN place IS NULL OR btrim(place) = '' THEN 'Your Go verdict'
        ELSE 'Your Go verdict at ' || place
      END;
    ELSIF verdict_kind = 'avoid' THEN
      subject := CASE
        WHEN place IS NULL OR btrim(place) = '' THEN 'Your Avoid verdict'
        ELSE 'Your Avoid verdict at ' || place
      END;
    ELSE
      subject := 'Your post';
    END IF;
  ELSE
    RETURN NULL;
  END IF;

  IF p_hidden THEN
    IF reason_label IS NULL THEN
      RETURN subject || ' was hidden by a moderator. You can appeal.';
    END IF;
    RETURN subject || ' was hidden for ' || reason_label || '. You can appeal.';
  END IF;
  RETURN subject || ' is visible again.';
END;
$$;

REVOKE ALL ON FUNCTION public.content_author_notice_body(TEXT, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_author_notice_body(TEXT, UUID, BOOLEAN, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_content_author(
  p_target_type TEXT,
  p_target_id UUID,
  p_hidden BOOLEAN,
  p_reason TEXT,
  p_actor UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  owner UUID;
  notice_kind TEXT;
  last_kind TEXT;
  notice_body TEXT;
  actor UUID;
  post_ref UUID;
BEGIN
  IF current_setting('app.appeal_decision', true) = 'on' THEN
    RETURN;
  END IF;
  IF p_target_type NOT IN ('post', 'comment', 'review') THEN
    RETURN;
  END IF;

  owner := public.content_target_owner(p_target_type, p_target_id);
  IF owner IS NULL THEN
    RETURN;
  END IF;

  notice_kind := CASE WHEN p_hidden THEN 'content_hidden' ELSE 'content_unhidden' END;

  SELECT s.last_kind INTO last_kind
  FROM public.content_author_notice_state s
  WHERE s.user_id = owner
    AND s.target_type = p_target_type
    AND s.target_id = p_target_id;

  IF last_kind IS NOT DISTINCT FROM notice_kind THEN
    RETURN;
  END IF;

  actor := p_actor;
  IF actor IS NOT NULL AND public.users_block_each_other(owner, actor) THEN
    RETURN;
  END IF;

  notice_body := public.content_author_notice_body(
    p_target_type,
    p_target_id,
    p_hidden,
    p_reason
  );
  IF notice_body IS NULL THEN
    RETURN;
  END IF;

  post_ref := CASE WHEN p_target_type = 'post' THEN p_target_id ELSE NULL END;

  INSERT INTO public.notifications (
    user_id, actor_id, kind, post_id, body, target_type, target_id, reason
  ) VALUES (
    owner,
    COALESCE(actor, owner),
    notice_kind,
    post_ref,
    notice_body,
    p_target_type,
    p_target_id,
    CASE WHEN p_hidden THEN p_reason ELSE NULL END
  );

  INSERT INTO public.content_author_notice_state (
    user_id, target_type, target_id, last_kind, updated_at
  ) VALUES (
    owner, p_target_type, p_target_id, notice_kind, now()
  )
  ON CONFLICT (user_id, target_type, target_id)
  DO UPDATE SET last_kind = EXCLUDED.last_kind, updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.notify_content_author(TEXT, UUID, BOOLEAN, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_content_author(TEXT, UUID, BOOLEAN, TEXT, UUID) TO service_role;

DROP FUNCTION IF EXISTS public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.list_moderation_actions(
  p_action TEXT DEFAULT NULL,
  p_target_type TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  actor_id UUID,
  actor_name TEXT,
  action TEXT,
  target_type TEXT,
  target_id UUID,
  target_preview TEXT,
  target_author_id UUID,
  restaurant_name TEXT,
  restaurant_city TEXT,
  target_available BOOLEAN,
  reason TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_action TEXT := NULLIF(btrim(COALESCE(p_action, '')), '');
  v_target TEXT := NULLIF(btrim(COALESCE(p_target_type, '')), '');
BEGIN
  PERFORM public.require_moderator();

  IF v_action IS NOT NULL AND v_action NOT IN (
    'hide', 'unhide', 'role_grant', 'role_revoke', 'appeal_uphold', 'appeal_restore'
  ) THEN
    RAISE EXCEPTION 'Unknown moderation action';
  END IF;
  IF v_target IS NOT NULL AND v_target NOT IN (
    'post', 'comment', 'review', 'user', 'appeal'
  ) THEN
    RAISE EXCEPTION 'Unknown report target';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.actor_id,
    CASE
      WHEN a.actor_id IS NULL THEN NULL
      ELSE (
        SELECT COALESCE(NULLIF(btrim(u.display_name), ''), u.username)
        FROM public.users u
        WHERE u.id = a.actor_id
      )
    END,
    a.action,
    a.target_type,
    a.target_id,
    CASE a.target_type
      WHEN 'post' THEN public.content_target_preview('post', a.target_id)
      WHEN 'comment' THEN public.content_target_preview('comment', a.target_id)
      WHEN 'review' THEN public.content_target_preview('review', a.target_id)
      WHEN 'user' THEN (
        SELECT COALESCE(NULLIF(btrim(u.display_name), ''), u.username)
        FROM public.users u
        WHERE u.id = a.target_id
      )
      WHEN 'appeal' THEN (
        SELECT public.content_target_preview(ap.target_type, ap.target_id)
        FROM public.content_appeals ap
        WHERE ap.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'post' THEN (SELECT p.user_id FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'comment' THEN (SELECT c.user_id FROM public.post_comments c WHERE c.id = a.target_id)
      WHEN 'review' THEN (SELECT v.user_id FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'user' THEN a.target_id
      WHEN 'appeal' THEN (SELECT ap.author_id FROM public.content_appeals ap WHERE ap.id = a.target_id)
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'review' THEN (SELECT v.restaurant_name FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'post' THEN (SELECT p.restaurant_name FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'appeal' THEN (
        SELECT COALESCE(v.restaurant_name, p.restaurant_name)
        FROM public.content_appeals ap
        LEFT JOIN public.restaurant_reviews v
          ON ap.target_type = 'review' AND v.id = ap.target_id
        LEFT JOIN public.posts p
          ON ap.target_type = 'post' AND p.id = ap.target_id
        WHERE ap.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'review' THEN (SELECT v.city FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'post' THEN (SELECT p.city FROM public.posts p WHERE p.id = a.target_id)
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'post' THEN EXISTS (SELECT 1 FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'comment' THEN EXISTS (SELECT 1 FROM public.post_comments c WHERE c.id = a.target_id)
      WHEN 'review' THEN EXISTS (SELECT 1 FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'user' THEN EXISTS (SELECT 1 FROM public.users u WHERE u.id = a.target_id)
      WHEN 'appeal' THEN EXISTS (SELECT 1 FROM public.content_appeals ap WHERE ap.id = a.target_id)
      ELSE false
    END,
    a.reason,
    a.created_at
  FROM public.moderation_actions a
  WHERE (v_action IS NULL OR a.action = v_action)
    AND (v_target IS NULL OR a.target_type = v_target)
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;
