/*
  A diner can block another diner. Blocked authors' posts and comments
  stay hidden from the blocker. The blocked diner still sees their own
  rows. A diner cannot block themselves.
*/

CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT user_blocks_not_self CHECK (blocker_id <> blocked_id)
);

CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx
  ON public.user_blocks (blocked_id);

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own blocks"
  ON public.user_blocks FOR SELECT
  TO authenticated
  USING (auth.uid() = blocker_id);

CREATE POLICY "Users can insert own blocks"
  ON public.user_blocks FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = blocker_id AND blocker_id <> blocked_id);

CREATE POLICY "Users can delete own blocks"
  ON public.user_blocks FOR DELETE
  TO authenticated
  USING (auth.uid() = blocker_id);

REVOKE ALL ON TABLE public.user_blocks FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.user_blocks TO authenticated;
GRANT ALL ON TABLE public.user_blocks TO service_role;

DROP POLICY IF EXISTS "Authenticated users can read posts" ON public.posts;

CREATE POLICY "Authenticated users can read posts"
  ON public.posts FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (
      hidden_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = posts.user_id AND u.hidden_at IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE b.blocker_id = auth.uid() AND b.blocked_id = posts.user_id
      )
    )
  );

DROP POLICY IF EXISTS "Authenticated users can read post comments" ON public.post_comments;

CREATE POLICY "Authenticated users can read post comments"
  ON public.post_comments FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (
      hidden_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = post_comments.user_id AND u.hidden_at IS NOT NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE b.blocker_id = auth.uid() AND b.blocked_id = post_comments.user_id
      )
    )
  );
