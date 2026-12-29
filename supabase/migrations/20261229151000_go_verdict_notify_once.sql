-- Notify each follower at most once per Go verdict.
--
-- Switching a verdict from Go to Avoid clears the follower's unread alert.
-- Switching back to Go used to insert a fresh unread alert every time, so a
-- diner could resurface the same alert for every same-city follower by
-- toggling Avoid and Go in a loop (updates are not rate-limited).
--
-- go_verdict_notices remembers which (follower, verdict post) pairs were
-- already alerted, even after the unread alert is cleared. It is written
-- only by the SECURITY DEFINER trigger and is not readable by clients.

CREATE TABLE IF NOT EXISTS public.go_verdict_notices (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id UUID NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS go_verdict_notices_post_id_idx
  ON public.go_verdict_notices (post_id);

ALTER TABLE public.go_verdict_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.go_verdict_notices FROM PUBLIC, anon, authenticated;

-- Pairs already alerted before this migration keep their once-only status.
INSERT INTO public.go_verdict_notices (user_id, post_id)
SELECT DISTINCT n.user_id, n.post_id
FROM public.notifications n
WHERE n.kind = 'go_verdict'
  AND n.post_id IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.notify_go_verdict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  follower RECORD;
  claimed INTEGER;
BEGIN
  IF NEW.verdict IS DISTINCT FROM 'go' THEN
    RETURN NEW;
  END IF;
  IF NEW.hidden_at IS NOT NULL OR public.is_user_hidden(NEW.user_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.verdict = 'go' THEN
    RETURN NEW;
  END IF;
  IF NEW.city_key IS NULL OR NEW.city_key = '' THEN
    RETURN NEW;
  END IF;

  FOR follower IN
    SELECT u.id AS user_id
    FROM public.user_follows f
    JOIN public.users u ON u.id = f.follower_id
    WHERE f.following_id = NEW.user_id
      AND f.follower_id <> NEW.user_id
      AND public.city_key(u.city) = NEW.city_key
      AND NOT public.is_user_hidden(u.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = f.follower_id AND b.blocked_id = NEW.user_id)
           OR (b.blocker_id = NEW.user_id AND b.blocked_id = f.follower_id)
      )
  LOOP
    INSERT INTO public.go_verdict_notices (user_id, post_id)
    VALUES (follower.user_id, NEW.id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS claimed = ROW_COUNT;
    IF claimed > 0 AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = follower.user_id
        AND n.actor_id = NEW.user_id
        AND n.kind = 'go_verdict'
        AND n.post_id = NEW.id
    ) THEN
      INSERT INTO public.notifications (user_id, actor_id, kind, post_id)
      VALUES (follower.user_id, NEW.user_id, 'go_verdict', NEW.id);
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_go_verdict() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_go_verdict() TO service_role;
