/*
  Cap how fast a signed-in diner can post, comment, like, or follow.

  Each accepted write is recorded. Deleting the post, comment, like, or
  follow does not erase that record, so the cap still holds. The service
  role is not capped. A rejected write raises an error and inserts nothing.
  Clients cannot read or write the record.
*/

CREATE TABLE IF NOT EXISTS public.write_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('post', 'comment', 'like', 'follow')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS write_events_user_kind_created_idx
  ON public.write_events (user_id, kind, created_at DESC);

ALTER TABLE public.write_events ENABLE ROW LEVEL SECURITY;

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
  ELSE
    RETURN NEW;
  END IF;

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

DROP TRIGGER IF EXISTS enforce_post_rate_limit ON public.posts;
CREATE TRIGGER enforce_post_rate_limit
  BEFORE INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

DROP TRIGGER IF EXISTS enforce_comment_rate_limit ON public.post_comments;
CREATE TRIGGER enforce_comment_rate_limit
  BEFORE INSERT ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

DROP TRIGGER IF EXISTS enforce_like_rate_limit ON public.post_likes;
CREATE TRIGGER enforce_like_rate_limit
  BEFORE INSERT ON public.post_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

DROP TRIGGER IF EXISTS enforce_follow_rate_limit ON public.user_follows;
CREATE TRIGGER enforce_follow_rate_limit
  BEFORE INSERT ON public.user_follows
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

REVOKE ALL ON FUNCTION public.enforce_write_rate_limit() FROM PUBLIC;
REVOKE ALL ON TABLE public.write_events FROM PUBLIC, anon, authenticated;
