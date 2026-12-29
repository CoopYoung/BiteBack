/*
  Author notices when a post, comment, review, or verdict is hidden or
  unhidden. The existing notifications table carries the row. Copy names
  what happened and the reason category. Reporter identities stay out of
  the notice. A hide or unhide writes at most one notice per state change.

  Auto-hide runs as the reporter. The notice actor is the author, never
  the reporter. A moderator hide uses the moderator as actor, and the
  notice body still omits that name. If either diner blocked the other,
  the notice is skipped.
*/

ALTER TABLE public.notifications
  ALTER COLUMN actor_id DROP NOT NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS body TEXT,
  ADD COLUMN IF NOT EXISTS target_type TEXT,
  ADD COLUMN IF NOT EXISTS target_id UUID,
  ADD COLUMN IF NOT EXISTS reason TEXT;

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
    'appeal_restored'
  ));

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_body_len;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_body_len
  CHECK (body IS NULL OR char_length(body) <= 280);

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_target_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_target_type_check
  CHECK (
    target_type IS NULL
    OR target_type IN ('post', 'comment', 'review', 'user')
  );

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_reason_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_reason_check
  CHECK (
    reason IS NULL
    OR reason IN ('spam', 'harassment', 'inappropriate', 'false_info', 'other')
  );

CREATE INDEX IF NOT EXISTS notifications_target_idx
  ON public.notifications (user_id, target_type, target_id, kind, created_at DESC);

CREATE TABLE IF NOT EXISTS public.content_author_notice_state (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'review')),
  target_id UUID NOT NULL,
  last_kind TEXT NOT NULL CHECK (last_kind IN ('content_hidden', 'content_unhidden')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, target_type, target_id)
);

ALTER TABLE public.content_author_notice_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.content_author_notice_state FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.content_author_notice_state TO service_role;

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
  NEW.post_id := OLD.post_id;
  NEW.body := OLD.body;
  NEW.target_type := OLD.target_type;
  NEW.target_id := OLD.target_id;
  NEW.reason := OLD.reason;
  NEW.created_at := OLD.created_at;
  IF OLD.read_at IS NOT NULL OR NEW.read_at IS NULL THEN
    NEW.read_at := OLD.read_at;
  ELSE
    NEW.read_at := now();
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_notification_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_notification_update() TO service_role;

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
    ELSE 'other'
  END;
$$;

REVOKE ALL ON FUNCTION public.content_reason_label(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_reason_label(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.content_target_is_hidden(
  p_target_type TEXT,
  p_target_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  hidden BOOLEAN := false;
BEGIN
  IF p_target_type = 'post' THEN
    SELECT hidden_at IS NOT NULL INTO hidden FROM public.posts WHERE id = p_target_id;
  ELSIF p_target_type = 'comment' THEN
    SELECT hidden_at IS NOT NULL INTO hidden FROM public.post_comments WHERE id = p_target_id;
  ELSIF p_target_type = 'review' THEN
    SELECT hidden_at IS NOT NULL INTO hidden FROM public.restaurant_reviews WHERE id = p_target_id;
  ELSIF p_target_type = 'user' THEN
    SELECT hidden_at IS NOT NULL INTO hidden FROM public.users WHERE id = p_target_id;
  END IF;
  RETURN COALESCE(hidden, false);
END;
$$;

REVOKE ALL ON FUNCTION public.content_target_is_hidden(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_target_is_hidden(TEXT, UUID) TO service_role;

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
  SELECT COALESCE(
    (
      SELECT r.reason
      FROM public.content_reports r
      WHERE r.target_type = p_target_type
        AND r.target_id = p_target_id
      GROUP BY r.reason
      ORDER BY COUNT(*) DESC, MAX(r.created_at) DESC, r.reason
      LIMIT 1
    ),
    'other'
  );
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
    RETURN subject || ' was hidden for ' || reason_label || '. You can appeal.';
  END IF;
  RETURN subject || ' is visible again.';
END;
$$;

REVOKE ALL ON FUNCTION public.content_author_notice_body(TEXT, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.content_author_notice_body(TEXT, UUID, BOOLEAN, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.users_block_each_other(p_left UUID, p_right UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_left IS NOT NULL
    AND p_right IS NOT NULL
    AND p_left IS DISTINCT FROM p_right
    AND EXISTS (
      SELECT 1
      FROM public.user_blocks b
      WHERE (b.blocker_id = p_left AND b.blocked_id = p_right)
         OR (b.blocker_id = p_right AND b.blocked_id = p_left)
    );
$$;

REVOKE ALL ON FUNCTION public.users_block_each_other(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.users_block_each_other(UUID, UUID) TO service_role;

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
    COALESCE(p_reason, 'other')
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
    CASE WHEN p_hidden THEN COALESCE(p_reason, 'other') ELSE NULL END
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

DROP FUNCTION IF EXISTS public.set_content_hidden(TEXT, UUID, BOOLEAN);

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
DECLARE
  was_hidden BOOLEAN;
  actor UUID;
  reason TEXT;
BEGIN
  was_hidden := public.content_target_is_hidden(p_target_type, p_target_id);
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
    PERFORM set_config('app.moderation_write', 'off', true);
    RAISE EXCEPTION 'Unknown report target';
  END IF;

  PERFORM set_config('app.moderation_write', 'off', true);

  IF was_hidden IS DISTINCT FROM p_hidden THEN
    actor := CASE
      WHEN public.is_moderator() THEN auth.uid()
      ELSE NULL
    END;
    reason := public.content_report_reason_for(p_target_type, p_target_id);
    PERFORM public.notify_content_author(
      p_target_type,
      p_target_id,
      p_hidden,
      reason,
      actor
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_content_hidden(TEXT, UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_content_hidden(TEXT, UUID, BOOLEAN) TO service_role;
