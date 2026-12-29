/*
  Automatic hides from the report threshold store a null actor. A later
  account deletion also leaves actor_id null. The log needs those cases
  apart:
  - automatic = true: "Automatic (report threshold)"
  - actor_id null and actor_deleted = true: "Deleted account"
  - actor_id null and neither flag: "System"

  automatic is true only when the original actor was null at insert time,
  which is the auto-hide path. A missing actor that is nulled because the
  user row is already gone stays automatic = false and sets actor_deleted.

  Historical backfill limitation: older rows do not record whether a null
  actor was written at hide time or cleared later by account deletion.
  This migration marks a row automatic only when it matches the auto-hide
  pattern: a hide, no actor currently stored, and at least 3 distinct
  reports on that target at or before the log time. Other null-actor rows
  are treated as deleted accounts because the original actor id is gone.

  list_moderation_actions returns both flags. EXECUTE stays with
  authenticated. record_moderation_action stays service_role only.
*/

ALTER TABLE public.moderation_actions
  ADD COLUMN IF NOT EXISTS automatic BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.moderation_actions
  ADD COLUMN IF NOT EXISTS actor_deleted BOOLEAN NOT NULL DEFAULT false;

-- The log is append-only. Allow only this one-time backfill, then restore
-- the trigger in the same migration transaction.
ALTER TABLE public.moderation_actions DISABLE TRIGGER prevent_moderation_action_update;

UPDATE public.moderation_actions a
SET automatic = true
WHERE a.actor_id IS NULL
  AND a.action = 'hide'
  AND a.automatic = false
  AND (
    SELECT COUNT(DISTINCT r.reporter_id)
    FROM public.content_reports r
    WHERE r.target_type = a.target_type
      AND r.target_id = a.target_id
      AND r.created_at <= a.created_at
  ) >= 3;

UPDATE public.moderation_actions
SET actor_deleted = true
WHERE actor_id IS NULL
  AND automatic = false
  AND actor_deleted = false;

ALTER TABLE public.moderation_actions ENABLE TRIGGER prevent_moderation_action_update;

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
     AND NEW.automatic IS NOT DISTINCT FROM OLD.automatic
     AND NEW.actor_id IS NULL
     AND OLD.actor_id IS NOT NULL THEN
    NEW.actor_deleted := true;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'moderation_actions is append-only';
END;
$$;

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
DECLARE
  actor UUID := p_actor;
  is_automatic BOOLEAN := p_actor IS NULL;
  deleted BOOLEAN := false;
BEGIN
  IF actor IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = actor
  ) THEN
    actor := NULL;
    deleted := true;
  END IF;

  INSERT INTO public.moderation_actions (
    actor_id, action, target_type, target_id, reason, automatic, actor_deleted
  ) VALUES (
    actor,
    p_action,
    p_target_type,
    p_target_id,
    NULLIF(btrim(COALESCE(p_reason, '')), ''),
    is_automatic,
    deleted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_moderation_action(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_moderation_action(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;

DROP FUNCTION IF EXISTS public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.list_moderation_actions(
  p_action TEXT DEFAULT NULL,
  p_target_type TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  actor_id UUID,
  actor_name TEXT,
  action TEXT,
  target_type TEXT,
  target_id UUID,
  target_preview TEXT,
  target_author_id UUID,
  restaurant_name TEXT,
  restaurant_city TEXT,
  target_available BOOLEAN,
  reason TEXT,
  created_at TIMESTAMPTZ,
  automatic BOOLEAN,
  actor_deleted BOOLEAN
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
    CASE
      WHEN a.actor_id IS NULL THEN NULL
      ELSE (
        SELECT COALESCE(NULLIF(btrim(u.display_name), ''), u.username)
        FROM public.users u
        WHERE u.id = a.actor_id
      )
    END,
    a.action,
    a.target_type,
    a.target_id,
    CASE a.target_type
      WHEN 'post' THEN public.content_target_preview('post', a.target_id)
      WHEN 'comment' THEN public.content_target_preview('comment', a.target_id)
      WHEN 'review' THEN public.content_target_preview('review', a.target_id)
      WHEN 'user' THEN (
        SELECT COALESCE(NULLIF(btrim(u.display_name), ''), u.username)
        FROM public.users u
        WHERE u.id = a.target_id
      )
      WHEN 'appeal' THEN (
        SELECT public.content_target_preview(ap.target_type, ap.target_id)
        FROM public.content_appeals ap
        WHERE ap.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'post' THEN (SELECT p.user_id FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'comment' THEN (SELECT c.user_id FROM public.post_comments c WHERE c.id = a.target_id)
      WHEN 'review' THEN (SELECT v.user_id FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'user' THEN a.target_id
      WHEN 'appeal' THEN (SELECT ap.author_id FROM public.content_appeals ap WHERE ap.id = a.target_id)
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'review' THEN (SELECT v.restaurant_name FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'post' THEN (SELECT p.restaurant_name FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'appeal' THEN (
        SELECT COALESCE(v.restaurant_name, p.restaurant_name)
        FROM public.content_appeals ap
        LEFT JOIN public.restaurant_reviews v
          ON ap.target_type = 'review' AND v.id = ap.target_id
        LEFT JOIN public.posts p
          ON ap.target_type = 'post' AND p.id = ap.target_id
        WHERE ap.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'review' THEN (SELECT v.city FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'post' THEN (SELECT p.city FROM public.posts p WHERE p.id = a.target_id)
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'post' THEN EXISTS (SELECT 1 FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'comment' THEN EXISTS (SELECT 1 FROM public.post_comments c WHERE c.id = a.target_id)
      WHEN 'review' THEN EXISTS (SELECT 1 FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'user' THEN EXISTS (SELECT 1 FROM public.users u WHERE u.id = a.target_id)
      WHEN 'appeal' THEN EXISTS (SELECT 1 FROM public.content_appeals ap WHERE ap.id = a.target_id)
      ELSE false
    END,
    a.reason,
    a.created_at,
    a.automatic,
    a.actor_deleted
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
