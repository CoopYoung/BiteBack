/*
  Refund a consumed receipt scan when the vision provider fails.

  consume_receipt_scan charges the diner before the provider call.
  refund_receipt_scan gives that charge back atomically: it deletes the
  diner's newest scan event from today and decrements the global count.
  not_receipt and unreadable results are not refunded by the edge
  function. Clients cannot call this helper.
*/

CREATE OR REPLACE FUNCTION public.refund_receipt_scan(p_user_id uuid)
RETURNS TABLE (
  refunded BOOLEAN,
  scans_used INTEGER,
  scans_remaining INTEGER,
  daily_cap INTEGER,
  tier TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  settings public.scan_quota_settings;
  user_tier TEXT;
  cap INTEGER;
  used INTEGER;
  event_id UUID;
  today DATE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'refund_receipt_scan is limited to service_role';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'missing user';
  END IF;

  today := (timezone('utc', now()))::date;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_user_id::text),
    pg_catalog.hashtext('receipt_scan')
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('global'),
    pg_catalog.hashtext('receipt_scan_global')
  );

  SELECT id INTO event_id
  FROM public.receipt_scan_events
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('day', timezone('utc', now()))
  ORDER BY created_at DESC, id DESC
  LIMIT 1
  FOR UPDATE;

  IF event_id IS NULL THEN
    refunded := false;
  ELSE
    DELETE FROM public.receipt_scan_events WHERE id = event_id;
    UPDATE public.receipt_scan_global_daily
    SET scan_count = GREATEST(scan_count - 1, 0)
    WHERE day = today;
    refunded := true;
  END IF;

  SELECT * INTO settings FROM public.scan_quota_caps();
  IF settings.id IS NULL THEN
    settings.free_daily_cap := 10;
    settings.premium_daily_cap := 100;
    settings.global_daily_cap := 2000;
  END IF;

  user_tier := public.scan_tier_for_user(p_user_id);
  cap := CASE WHEN user_tier = 'premium' THEN settings.premium_daily_cap ELSE settings.free_daily_cap END;

  SELECT count(*)::INTEGER INTO used
  FROM public.receipt_scan_events
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('day', timezone('utc', now()));

  scans_used := used;
  daily_cap := cap;
  scans_remaining := GREATEST(cap - used, 0);
  tier := user_tier;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.refund_receipt_scan(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_receipt_scan(uuid) TO service_role;
