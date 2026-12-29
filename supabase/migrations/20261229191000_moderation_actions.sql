/*
  Append-only moderator action log.

  Hide, unhide, role changes, and later appeal decisions write a row
  server-side. Moderators can read the log. Nobody updates or deletes it.
  Auto-hide records a null actor so the reporter is not stored as the
  moderator.
*/

CREATE TABLE IF NOT EXISTS public.moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN (
    'hide',
    'unhide',
    'role_grant',
    'role_revoke',
    'appeal_uphold',
    'appeal_restore'
  )),
  target_type TEXT NOT NULL CHECK (target_type IN (
    'post',
    'comment',
    'review',
    'user',
    'appeal'
  )),
  target_id UUID NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT moderation_actions_reason_len CHECK (reason IS NULL OR char_length(reason) <= 500)
);

CREATE INDEX IF NOT EXISTS moderation_actions_created_idx
  ON public.moderation_actions (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS moderation_actions_action_idx
  ON public.moderation_actions (action, created_at DESC);

CREATE INDEX IF NOT EXISTS moderation_actions_target_idx
  ON public.moderation_actions (target_type, created_at DESC);

ALTER TABLE public.moderation_actions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Moderators can read the action log"
  ON public.moderation_actions FOR SELECT
  TO authenticated
  USING (public.is_moderator());

REVOKE ALL ON TABLE public.moderation_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.moderation_actions TO authenticated;
GRANT ALL ON TABLE public.moderation_actions TO service_role;

CREATE OR REPLACE FUNCTION public.prevent_moderation_action_mutate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Account deletion sets actor_id to null. That is the only allowed change.
  IF TG_OP = 'UPDATE'
     AND NEW.id = OLD.id
     AND NEW.action = OLD.action
     AND NEW.target_type = OLD.target_type
     AND NEW.target_id = OLD.target_id
     AND NEW.reason IS NOT DISTINCT FROM OLD.reason
     AND NEW.created_at = OLD.created_at
     AND NEW.actor_id IS NULL
     AND OLD.actor_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'moderation_actions is append-only';
END;
$$;

DROP TRIGGER IF EXISTS prevent_moderation_action_update ON public.moderation_actions;
CREATE TRIGGER prevent_moderation_action_update
  BEFORE UPDATE OR DELETE ON public.moderation_actions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_moderation_action_mutate();

REVOKE ALL ON FUNCTION public.prevent_moderation_action_mutate() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_moderation_action_mutate() TO service_role;

CREATE OR REPLACE FUNCTION public.record_moderation_action(
  p_actor UUID,
  p_action TEXT,
  p_target_type TEXT,
  p_target_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.moderation_actions (
    actor_id, action, target_type, target_id, reason
  ) VALUES (
    p_actor,
    p_action,
    p_target_type,
    p_target_id,
    NULLIF(btrim(COALESCE(p_reason, '')), '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_moderation_action(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_moderation_action(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.log_user_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.record_moderation_action(
      auth.uid(),
      'role_grant',
      'user',
      NEW.user_id,
      NEW.role
    );
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM public.record_moderation_action(
      auth.uid(),
      'role_grant',
      'user',
      NEW.user_id,
      NEW.role
    );
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    PERFORM public.record_moderation_action(
      auth.uid(),
      'role_revoke',
      'user',
      OLD.user_id,
      OLD.role
    );
    RETURN OLD;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS log_user_role_change ON public.user_roles;
CREATE TRIGGER log_user_role_change
  AFTER INSERT OR UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW
  EXECUTE FUNCTION public.log_user_role_change();

REVOKE ALL ON FUNCTION public.log_user_role_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_user_role_change() TO service_role;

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
    PERFORM public.record_moderation_action(
      actor,
      CASE WHEN p_hidden THEN 'hide' ELSE 'unhide' END,
      p_target_type,
      p_target_id,
      reason
    );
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

CREATE OR REPLACE FUNCTION public.list_moderation_actions(
  p_action TEXT DEFAULT NULL,
  p_target_type TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  actor_id UUID,
  action TEXT,
  target_type TEXT,
  target_id UUID,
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
    a.action,
    a.target_type,
    a.target_id,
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
