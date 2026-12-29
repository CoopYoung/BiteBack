/*
  Notification preferences and extra notification kinds.

  Each diner can turn likes, comments, follows, friends' Go verdicts,
  Bitter Scale or restaurant trend changes, and budget reminders on or
  off. A missing row means every category stays on, which matches the
  previous behavior. Moderation and account-security notices are not
  stored in this table and cannot be turned off.

  notifications.actor_id becomes nullable so a system notice can omit
  an actor. restaurant_name and city carry the place for a trend or Go
  alert after the post is gone. Deleting a post sets post_id to null
  instead of removing the alert, so a tap can say the item is gone.
*/

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  likes BOOLEAN NOT NULL DEFAULT true,
  comments BOOLEAN NOT NULL DEFAULT true,
  follows BOOLEAN NOT NULL DEFAULT true,
  go_verdicts BOOLEAN NOT NULL DEFAULT true,
  bitter_trends BOOLEAN NOT NULL DEFAULT true,
  budget_reminders BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own notification preferences"
  ON public.notification_preferences FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.notification_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.notification_preferences TO authenticated;
GRANT ALL ON TABLE public.notification_preferences TO service_role;

ALTER TABLE public.notifications
  ALTER COLUMN actor_id DROP NOT NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS restaurant_name TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN (
    'like',
    'comment',
    'follow',
    'go_verdict',
    'content_hidden',
    'content_unhidden',
    'appeal_upheld',
    'appeal_restored',
    'bitter_trend',
    'budget_reminder',
    'moderation',
    'account_security'
  ));

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_post_id_fkey;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_post_id_fkey
  FOREIGN KEY (post_id) REFERENCES public.posts(id) ON DELETE SET NULL;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_actor_id_fkey;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_actor_id_fkey
  FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.lock_notification_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.user_id := OLD.user_id;
  NEW.actor_id := OLD.actor_id;
  NEW.kind := OLD.kind;
  -- Allow ON DELETE SET NULL to clear post_id. Any other rewrite stays locked.
  IF NEW.post_id IS NOT NULL THEN
    NEW.post_id := OLD.post_id;
  END IF;
  NEW.body := OLD.body;
  NEW.target_type := OLD.target_type;
  NEW.target_id := OLD.target_id;
  NEW.reason := OLD.reason;
  NEW.restaurant_name := OLD.restaurant_name;
  NEW.city := OLD.city;
  NEW.created_at := OLD.created_at;
  IF OLD.read_at IS NOT NULL OR NEW.read_at IS NULL THEN
    NEW.read_at := OLD.read_at;
  ELSE
    NEW.read_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.default_notification_preferences(p_user uuid)
RETURNS public.notification_preferences
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    p_user,
    true,
    true,
    true,
    true,
    true,
    true,
    now();
$$;

CREATE OR REPLACE FUNCTION public.get_my_notification_preferences()
RETURNS public.notification_preferences
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  prefs public.notification_preferences;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = diner;

  IF NOT FOUND THEN
    prefs := public.default_notification_preferences(diner);
  END IF;
  RETURN prefs;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_my_notification_preferences(
  p_likes boolean,
  p_comments boolean,
  p_follows boolean,
  p_go_verdicts boolean,
  p_bitter_trends boolean,
  p_budget_reminders boolean
)
RETURNS public.notification_preferences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  prefs public.notification_preferences;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_likes IS NULL OR p_comments IS NULL OR p_follows IS NULL
     OR p_go_verdicts IS NULL OR p_bitter_trends IS NULL
     OR p_budget_reminders IS NULL THEN
    RAISE EXCEPTION 'notification preference required';
  END IF;

  INSERT INTO public.notification_preferences (
    user_id, likes, comments, follows, go_verdicts, bitter_trends, budget_reminders, updated_at
  ) VALUES (
    diner, p_likes, p_comments, p_follows, p_go_verdicts, p_bitter_trends, p_budget_reminders, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    likes = EXCLUDED.likes,
    comments = EXCLUDED.comments,
    follows = EXCLUDED.follows,
    go_verdicts = EXCLUDED.go_verdicts,
    bitter_trends = EXCLUDED.bitter_trends,
    budget_reminders = EXCLUDED.budget_reminders,
    updated_at = now();

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = diner;
  RETURN prefs;
END;
$$;

CREATE OR REPLACE FUNCTION public.notification_kind_enabled(p_user uuid, p_kind text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  prefs public.notification_preferences;
BEGIN
  IF p_kind IN (
    'moderation',
    'account_security',
    'content_hidden',
    'content_unhidden',
    'appeal_upheld',
    'appeal_restored'
  ) THEN
    RETURN true;
  END IF;

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = p_user;

  IF NOT FOUND THEN
    RETURN true;
  END IF;

  IF p_kind = 'like' THEN
    RETURN prefs.likes;
  ELSIF p_kind = 'comment' THEN
    RETURN prefs.comments;
  ELSIF p_kind = 'follow' THEN
    RETURN prefs.follows;
  ELSIF p_kind = 'go_verdict' THEN
    RETURN prefs.go_verdicts;
  ELSIF p_kind = 'bitter_trend' THEN
    RETURN prefs.bitter_trends;
  ELSIF p_kind = 'budget_reminder' THEN
    RETURN prefs.budget_reminders;
  END IF;
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_notification_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.default_notification_preferences(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_kind_enabled(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_notification_preferences() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.lock_notification_update() TO service_role;
GRANT EXECUTE ON FUNCTION public.default_notification_preferences(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.notification_kind_enabled(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_notification_preferences() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean) TO authenticated, service_role;
