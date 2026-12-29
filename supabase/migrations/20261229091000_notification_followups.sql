/*
  Notification follow-ups.

  Indexes support deleting by actor or post, and the duplicate-alert check
  on (user_id, actor_id, kind, post_id).

  When a like, follow, or comment is removed, the matching unread alert is
  deleted. Read alerts stay: they are a history of what the diner already
  saw. An unread alert for an action that was undone would keep the badge
  count wrong. A later like or follow can write a new alert if the unread
  one was removed; a read alert still blocks a duplicate.
*/

CREATE INDEX IF NOT EXISTS notifications_actor_id_idx
  ON public.notifications (actor_id);

CREATE INDEX IF NOT EXISTS notifications_post_id_idx
  ON public.notifications (post_id);

CREATE INDEX IF NOT EXISTS notifications_dedupe_idx
  ON public.notifications (user_id, actor_id, kind, post_id);

CREATE OR REPLACE FUNCTION public.clear_unread_like_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.notifications
  WHERE actor_id = OLD.user_id
    AND kind = 'like'
    AND post_id = OLD.post_id
    AND read_at IS NULL;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS clear_unread_like_notification ON public.post_likes;
CREATE TRIGGER clear_unread_like_notification
  AFTER DELETE ON public.post_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_unread_like_notification();

CREATE OR REPLACE FUNCTION public.clear_unread_comment_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.notifications
  WHERE id = (
    SELECT id
    FROM public.notifications
    WHERE actor_id = OLD.user_id
      AND kind = 'comment'
      AND post_id = OLD.post_id
      AND read_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1
  );
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS clear_unread_comment_notification ON public.post_comments;
CREATE TRIGGER clear_unread_comment_notification
  AFTER DELETE ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_unread_comment_notification();

CREATE OR REPLACE FUNCTION public.clear_unread_follow_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.notifications
  WHERE user_id = OLD.following_id
    AND actor_id = OLD.follower_id
    AND kind = 'follow'
    AND read_at IS NULL;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS clear_unread_follow_notification ON public.user_follows;
CREATE TRIGGER clear_unread_follow_notification
  AFTER DELETE ON public.user_follows
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_unread_follow_notification();

REVOKE ALL ON FUNCTION public.clear_unread_like_notification() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.clear_unread_comment_notification() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.clear_unread_follow_notification() FROM PUBLIC;
