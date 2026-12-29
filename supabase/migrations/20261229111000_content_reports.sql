/*
  Reports for posts, comments, reviews, and diner profiles.

  One open report per reporter per target. A diner cannot report their
  own content. Report inserts share the write-rate lock used by posts,
  comments, likes, and follows. Twenty reports in an hour is the cap.

  Three distinct open reports hide the target. The threshold is the
  SQL constant content_hide_threshold().
*/

CREATE OR REPLACE FUNCTION public.content_hide_threshold()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT 3;
$$;

REVOKE ALL ON FUNCTION public.content_hide_threshold() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.content_hide_threshold() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'review', 'user')),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'inappropriate', 'false_info', 'other')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT content_reports_note_len CHECK (note IS NULL OR char_length(note) <= 280)
);

CREATE UNIQUE INDEX IF NOT EXISTS content_reports_one_open_idx
  ON public.content_reports (reporter_id, target_type, target_id)
  WHERE status = 'open';

CREATE INDEX IF NOT EXISTS content_reports_target_status_idx
  ON public.content_reports (target_type, target_id, status);

CREATE INDEX IF NOT EXISTS content_reports_reporter_idx
  ON public.content_reports (reporter_id, created_at DESC);

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own content reports"
  ON public.content_reports FOR SELECT
  TO authenticated
  USING (auth.uid() = reporter_id);

CREATE POLICY "Users can insert own content reports"
  ON public.content_reports FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = reporter_id);

REVOKE ALL ON TABLE public.content_reports FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.content_reports TO authenticated;
GRANT ALL ON TABLE public.content_reports TO service_role;

CREATE OR REPLACE FUNCTION public.content_target_owner(
  p_target_type TEXT,
  p_target_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  owner UUID;
BEGIN
  IF p_target_type = 'post' THEN
    SELECT user_id INTO owner FROM public.posts WHERE id = p_target_id;
  ELSIF p_target_type = 'comment' THEN
    SELECT user_id INTO owner FROM public.post_comments WHERE id = p_target_id;
  ELSIF p_target_type = 'review' THEN
    SELECT user_id INTO owner FROM public.restaurant_reviews WHERE id = p_target_id;
  ELSIF p_target_type = 'user' THEN
    SELECT id INTO owner FROM public.users WHERE id = p_target_id;
  END IF;
  RETURN owner;
END;
$$;

REVOKE ALL ON FUNCTION public.content_target_owner(TEXT, UUID) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.normalize_content_report()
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

  NEW.reporter_id := auth.uid();
  NEW.status := 'open';
  NEW.reviewed_by := NULL;
  NEW.reviewed_at := NULL;
  NEW.note := NULLIF(btrim(COALESCE(NEW.note, '')), '');
  IF NEW.note IS NOT NULL AND char_length(NEW.note) > 280 THEN
    NEW.note := left(NEW.note, 280);
  END IF;

  owner := public.content_target_owner(NEW.target_type, NEW.target_id);
  IF owner IS NULL THEN
    RAISE EXCEPTION 'Report target not found';
  END IF;
  IF owner = NEW.reporter_id THEN
    RAISE EXCEPTION 'Cannot report your own content';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_content_report ON public.content_reports;
CREATE TRIGGER normalize_content_report
  BEFORE INSERT ON public.content_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_content_report();

REVOKE ALL ON FUNCTION public.normalize_content_report() FROM PUBLIC;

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
  CHECK (kind IN ('post', 'comment', 'like', 'follow', 'report'));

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
    write_kind := 'post';
    cap := 10;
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

-- Name sorts after normalize_content_report so reporter_id is auth.uid()
-- before the rate-limit row is written.
DROP TRIGGER IF EXISTS rate_limit_content_report ON public.content_reports;
CREATE TRIGGER rate_limit_content_report
  BEFORE INSERT ON public.content_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

REVOKE ALL ON FUNCTION public.enforce_write_rate_limit() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.set_content_hidden(
  p_target_type TEXT,
  p_target_id UUID,
  p_hidden BOOLEAN
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM set_config('app.moderation_write', 'on', true);

  IF p_target_type = 'post' THEN
    UPDATE public.posts
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.post_comments
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSIF p_target_type = 'review' THEN
    UPDATE public.restaurant_reviews
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSIF p_target_type = 'user' THEN
    UPDATE public.users
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSE
    RAISE EXCEPTION 'Unknown report target';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_content_hidden(TEXT, UUID, BOOLEAN) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.auto_hide_reported_content()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  open_reporters INT;
BEGIN
  SELECT COUNT(DISTINCT reporter_id) INTO open_reporters
  FROM public.content_reports
  WHERE target_type = NEW.target_type
    AND target_id = NEW.target_id
    AND status = 'open';

  IF open_reporters >= public.content_hide_threshold() THEN
    PERFORM public.set_content_hidden(NEW.target_type, NEW.target_id, true);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS auto_hide_reported_content ON public.content_reports;
CREATE TRIGGER auto_hide_reported_content
  AFTER INSERT ON public.content_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.auto_hide_reported_content();

REVOKE ALL ON FUNCTION public.auto_hide_reported_content() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.purge_content_reports()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  kind TEXT;
BEGIN
  IF TG_TABLE_NAME = 'posts' THEN
    kind := 'post';
  ELSIF TG_TABLE_NAME = 'post_comments' THEN
    kind := 'comment';
  ELSIF TG_TABLE_NAME = 'restaurant_reviews' THEN
    kind := 'review';
  ELSIF TG_TABLE_NAME = 'users' THEN
    kind := 'user';
  ELSE
    RETURN OLD;
  END IF;

  DELETE FROM public.content_reports
  WHERE target_type = kind AND target_id = OLD.id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS purge_post_reports ON public.posts;
CREATE TRIGGER purge_post_reports
  AFTER DELETE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.purge_content_reports();

DROP TRIGGER IF EXISTS purge_comment_reports ON public.post_comments;
CREATE TRIGGER purge_comment_reports
  AFTER DELETE ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.purge_content_reports();

DROP TRIGGER IF EXISTS purge_review_reports ON public.restaurant_reviews;
CREATE TRIGGER purge_review_reports
  AFTER DELETE ON public.restaurant_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.purge_content_reports();

DROP TRIGGER IF EXISTS purge_user_reports ON public.users;
CREATE TRIGGER purge_user_reports
  AFTER DELETE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.purge_content_reports();

REVOKE ALL ON FUNCTION public.purge_content_reports() FROM PUBLIC;
