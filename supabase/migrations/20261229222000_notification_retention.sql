/*
  Delete read notifications older than 90 days.

  cleanup_read_notifications() is limited to the service role, matching
  cleanup_app_errors(). Clients cannot execute it. Unread rows stay
  until the diner reads them. Dedupe keys older than 90 days are
  removed in the same run so a later like can notify again.

  Hosted schedule: see RELEASING.md. Enable pg_cron, then run the
  cleanup as the service role once a day.
*/

CREATE OR REPLACE FUNCTION public.cleanup_read_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  removed integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'cleanup_read_notifications is limited to service_role';
  END IF;

  DELETE FROM public.notifications
  WHERE read_at IS NOT NULL
    AND read_at < now() - interval '90 days';
  GET DIAGNOSTICS removed = ROW_COUNT;

  DELETE FROM public.notification_dedupe
  WHERE last_notified_at < now() - interval '90 days';

  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_read_notifications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_read_notifications() TO service_role;
