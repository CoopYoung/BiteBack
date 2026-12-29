/*
  A moderator could not delete their own account.

  delete_own_account() deletes the public.users row, which cascades to
  user_roles. The role-change trigger then logged role_revoke with
  actor_id = auth.uid(), but that users row is already gone, so the
  moderation_actions actor foreign key rejected the insert and the whole
  deletion failed.

  record_moderation_action() now stores a null actor when the actor no
  longer exists, the same value the log keeps after an actor is deleted
  later (ON DELETE SET NULL). The role change is still logged.
*/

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
BEGIN
  IF actor IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = actor
  ) THEN
    actor := NULL;
  END IF;

  INSERT INTO public.moderation_actions (
    actor_id, action, target_type, target_id, reason
  ) VALUES (
    actor,
    p_action,
    p_target_type,
    p_target_id,
    NULLIF(btrim(COALESCE(p_reason, '')), '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_moderation_action(UUID, TEXT, TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_moderation_action(UUID, TEXT, TEXT, UUID, TEXT) TO service_role;
