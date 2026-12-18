/*
  One like per diner per community post.

  likes_count on posts is maintained here. A value sent by the client on
  insert is ignored, and diners cannot update that column themselves.
  A diner can read, add, and remove only their own like. Deleting the
  post or the account removes the like.
*/

CREATE TABLE IF NOT EXISTS public.post_likes (
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS post_likes_user_id_idx
  ON public.post_likes (user_id);

ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own post likes"
  ON public.post_likes FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own post likes"
  ON public.post_likes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own post likes"
  ON public.post_likes FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.reset_post_likes_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.likes_count := 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS reset_post_likes_count ON public.posts;
CREATE TRIGGER reset_post_likes_count
  BEFORE INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_post_likes_count();

CREATE OR REPLACE FUNCTION public.sync_post_likes_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target UUID := COALESCE(NEW.post_id, OLD.post_id);
BEGIN
  UPDATE public.posts
  SET likes_count = (
    SELECT COUNT(*)::INT
    FROM public.post_likes
    WHERE post_id = target
  )
  WHERE id = target;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS sync_post_likes_count ON public.post_likes;
CREATE TRIGGER sync_post_likes_count
  AFTER INSERT OR DELETE ON public.post_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_post_likes_count();

REVOKE ALL ON FUNCTION public.reset_post_likes_count() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_post_likes_count() FROM PUBLIC;
