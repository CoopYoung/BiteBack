/*
  Comments on a community post.

  comments_count on posts is maintained here. A value sent by the client
  on insert is ignored. The comment body is trimmed and capped at 280
  characters. The display name is copied from the author's profile, so a
  client-supplied name is ignored. Signed-in diners can read every
  comment. They can insert and delete only their own. Deleting the post
  or the account removes the comment.
*/

CREATE TABLE IF NOT EXISTS public.post_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT post_comments_body_len CHECK (char_length(btrim(body)) BETWEEN 1 AND 280)
);

CREATE INDEX IF NOT EXISTS post_comments_post_id_idx
  ON public.post_comments (post_id, created_at);

CREATE INDEX IF NOT EXISTS post_comments_user_id_idx
  ON public.post_comments (user_id);

ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read post comments"
  ON public.post_comments FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can insert own post comments"
  ON public.post_comments FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own post comments"
  ON public.post_comments FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.normalize_post_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  author_name TEXT;
BEGIN
  NEW.body := btrim(NEW.body);
  IF NEW.body IS NULL OR char_length(NEW.body) = 0 THEN
    RAISE EXCEPTION 'comment body required' USING ERRCODE = '23514';
  END IF;
  IF char_length(NEW.body) > 280 THEN
    NEW.body := left(NEW.body, 280);
  END IF;

  SELECT COALESCE(NULLIF(btrim(display_name), ''), username)
    INTO author_name
  FROM public.users
  WHERE id = NEW.user_id;

  IF author_name IS NULL OR char_length(author_name) = 0 THEN
    RAISE EXCEPTION 'comment author missing' USING ERRCODE = '23503';
  END IF;
  NEW.display_name := author_name;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_post_comment ON public.post_comments;
CREATE TRIGGER normalize_post_comment
  BEFORE INSERT OR UPDATE ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_post_comment();

CREATE OR REPLACE FUNCTION public.reset_post_comments_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.comments_count := 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reset_post_comments_count ON public.posts;
CREATE TRIGGER reset_post_comments_count
  BEFORE INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_post_comments_count();

CREATE OR REPLACE FUNCTION public.sync_post_comments_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target UUID := COALESCE(NEW.post_id, OLD.post_id);
BEGIN
  UPDATE public.posts
  SET comments_count = (
    SELECT COUNT(*)::INT
    FROM public.post_comments
    WHERE post_id = target
  )
  WHERE id = target;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS sync_post_comments_count ON public.post_comments;
CREATE TRIGGER sync_post_comments_count
  AFTER INSERT OR DELETE ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_post_comments_count();

REVOKE ALL ON FUNCTION public.normalize_post_comment() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reset_post_comments_count() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_post_comments_count() FROM PUBLIC;
