/*
  PR #88 review fixes.

  1. apply_premium_entitlement orders events by event timestamp. An event
     older than the last applied event for that diner is ignored, so a late
     RENEWAL or INITIAL_PURCHASE cannot re-grant premium after a newer
     EXPIRATION or refund. Rows are locked so concurrent events serialize.
  2. A CANCELLATION only keeps access when the caller says the entitlement is
     still active. A refund (cancel_reason CUSTOMER_SUPPORT) or a
     cancellation whose expiration already passed now revokes premium.
  3. TRANSFER can carry the source diner's stored expiration to the
     destination, so a transferred subscription still lapses on time.
  4. revenuecat_webhook_events gains processed_ok. An event is only treated
     as a duplicate after it was applied, so a delivery whose apply failed
     is retried instead of being dropped.
  5. scan_tier_for_user reads the server entitlement and treats premium as
     lapsed once user_subscriptions.expires_at has passed, even if the
     EXPIRATION webhook is late or missing.
*/

ALTER TABLE public.revenuecat_webhook_events
  ADD COLUMN IF NOT EXISTS processed_ok boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.record_revenuecat_event(
  p_event_id text,
  p_event_type text,
  p_app_user_id uuid,
  p_environment text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  claimed integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  -- Claim a new event, or re-claim one whose earlier attempt did not finish.
  -- A finished event, or one claimed less than two minutes ago, is a duplicate.
  INSERT INTO public.revenuecat_webhook_events (
    event_id, event_type, app_user_id, environment, processed_ok
  ) VALUES (
    left(trim(p_event_id), 128),
    left(trim(p_event_type), 64),
    p_app_user_id,
    CASE
      WHEN p_environment IN ('SANDBOX', 'PRODUCTION') THEN p_environment
      ELSE NULL
    END,
    false
  )
  ON CONFLICT (event_id) DO UPDATE SET
    processed_at = now()
  WHERE public.revenuecat_webhook_events.processed_ok = false
    AND public.revenuecat_webhook_events.processed_at < now() - interval '2 minutes';

  GET DIAGNOSTICS claimed = ROW_COUNT;
  RETURN claimed > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_revenuecat_event(p_event_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  UPDATE public.revenuecat_webhook_events
  SET processed_ok = true
  WHERE event_id = left(trim(p_event_id), 128);
END;
$$;

REVOKE ALL ON FUNCTION public.finish_revenuecat_event(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.release_revenuecat_event(p_event_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  -- Drop an unfinished claim so the provider retry is processed.
  DELETE FROM public.revenuecat_webhook_events
  WHERE event_id = left(trim(p_event_id), 128)
    AND processed_ok = false;
END;
$$;

REVOKE ALL ON FUNCTION public.release_revenuecat_event(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_revenuecat_event(text) TO service_role;

GRANT EXECUTE ON FUNCTION public.finish_revenuecat_event(text) TO service_role;

DROP FUNCTION IF EXISTS public.apply_premium_entitlement(
  uuid, boolean, text, timestamptz, text, text, text, text, timestamptz
);

CREATE OR REPLACE FUNCTION public.apply_premium_entitlement(
  p_user_id uuid,
  p_is_premium boolean,
  p_entitlement text,
  p_expires_at timestamptz,
  p_store text,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_event_at timestamptz,
  p_expires_from_user uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  current_row public.user_subscriptions;
  next_premium boolean;
  next_expires timestamptz;
  source_expires timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user id required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id) THEN
    RETURN false;
  END IF;

  -- Serialize concurrent events for the same diner.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('premium_entitlement'),
    pg_catalog.hashtext(p_user_id::text)
  );

  SELECT * INTO current_row
  FROM public.user_subscriptions
  WHERE user_id = p_user_id
  FOR UPDATE;

  -- Ignore an event that happened before the last event applied to this diner.
  IF current_row.user_id IS NOT NULL
     AND current_row.last_event_at IS NOT NULL
     AND p_event_at IS NOT NULL
     AND p_event_at < current_row.last_event_at THEN
    RETURN COALESCE((SELECT is_premium FROM public.users WHERE id = p_user_id), false);
  END IF;

  next_premium := COALESCE(p_is_premium, false);
  next_expires := p_expires_at;

  -- A transfer carries no expiration. Copy it from the diner who lost it.
  IF p_event_type = 'TRANSFER'
     AND next_premium
     AND next_expires IS NULL
     AND p_expires_from_user IS NOT NULL THEN
    SELECT s.expires_at INTO source_expires
    FROM public.user_subscriptions s
    WHERE s.user_id = p_expires_from_user;
    next_expires := source_expires;
    IF source_expires IS NOT NULL AND source_expires <= now() THEN
      next_premium := false;
    END IF;
  END IF;

  -- Revoking the source of a transfer keeps its stored expiration so the
  -- destination can copy it.
  IF p_event_type = 'TRANSFER'
     AND NOT next_premium
     AND next_expires IS NULL
     AND current_row.user_id IS NOT NULL THEN
    next_expires := current_row.expires_at;
  END IF;

  -- A late EXPIRATION must not undo a later renewal that is still in force.
  IF p_event_type = 'EXPIRATION'
     AND current_row.user_id IS NOT NULL
     AND current_row.expires_at IS NOT NULL
     AND current_row.expires_at > now()
     AND (p_expires_at IS NULL OR current_row.expires_at > p_expires_at) THEN
    next_premium := current_row.is_active;
    next_expires := current_row.expires_at;
  END IF;

  -- Keep access after cancellation until the stored expiration, but only when
  -- the entitlement is still active. Refunds and already-ended periods revoke.
  IF p_event_type = 'CANCELLATION' AND COALESCE(p_is_premium, false) THEN
    IF current_row.expires_at IS NOT NULL AND current_row.expires_at > now() THEN
      next_premium := true;
      next_expires := current_row.expires_at;
    ELSIF p_expires_at IS NOT NULL AND p_expires_at > now() THEN
      next_premium := true;
      next_expires := p_expires_at;
    END IF;
  END IF;

  -- Billing issues keep access while the entitlement has not expired.
  IF p_event_type = 'BILLING_ISSUE' THEN
    IF COALESCE(p_expires_at, current_row.expires_at) IS NULL
       OR COALESCE(p_expires_at, current_row.expires_at) > now() THEN
      next_premium := COALESCE(current_row.is_active, p_is_premium, false)
        OR COALESCE(p_is_premium, false);
      next_expires := COALESCE(p_expires_at, current_row.expires_at);
    END IF;
  END IF;

  -- Premium never outlives a known expiration.
  IF next_premium AND next_expires IS NOT NULL AND next_expires <= now() THEN
    next_premium := false;
  END IF;

  UPDATE public.users
  SET is_premium = next_premium
  WHERE id = p_user_id;

  INSERT INTO public.user_subscriptions (
    user_id,
    entitlement,
    is_active,
    expires_at,
    store,
    environment,
    last_event_id,
    last_event_type,
    last_event_at,
    updated_at
  ) VALUES (
    p_user_id,
    left(COALESCE(NULLIF(trim(p_entitlement), ''), 'premium'), 64),
    next_premium,
    next_expires,
    CASE WHEN p_store IS NULL OR trim(p_store) = '' THEN NULL ELSE left(trim(p_store), 32) END,
    CASE WHEN p_environment IN ('SANDBOX', 'PRODUCTION') THEN p_environment ELSE NULL END,
    CASE WHEN p_event_id IS NULL OR trim(p_event_id) = '' THEN NULL ELSE left(trim(p_event_id), 128) END,
    CASE WHEN p_event_type IS NULL OR trim(p_event_type) = '' THEN NULL ELSE left(trim(p_event_type), 64) END,
    p_event_at,
    now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    entitlement = EXCLUDED.entitlement,
    is_active = EXCLUDED.is_active,
    expires_at = EXCLUDED.expires_at,
    store = COALESCE(EXCLUDED.store, public.user_subscriptions.store),
    environment = COALESCE(EXCLUDED.environment, public.user_subscriptions.environment),
    last_event_id = COALESCE(EXCLUDED.last_event_id, public.user_subscriptions.last_event_id),
    last_event_type = COALESCE(EXCLUDED.last_event_type, public.user_subscriptions.last_event_type),
    last_event_at = COALESCE(EXCLUDED.last_event_at, public.user_subscriptions.last_event_at),
    updated_at = now();

  RETURN next_premium;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_premium_entitlement(
  uuid, boolean, text, timestamptz, text, text, text, text, timestamptz, uuid
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_premium_entitlement(
  uuid, boolean, text, timestamptz, text, text, text, text, timestamptz, uuid
) TO service_role;

-- The scan quota reads the server-side entitlement and lapses at expires_at.
CREATE OR REPLACE FUNCTION public.scan_tier_for_user(p_user_id uuid)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  premium BOOLEAN;
  sub_active BOOLEAN;
  sub_expires timestamptz;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'free';
  END IF;
  SELECT COALESCE(is_premium, false) INTO premium
  FROM public.users
  WHERE id = p_user_id;
  IF premium IS NOT TRUE THEN
    RETURN 'free';
  END IF;

  SELECT s.is_active, s.expires_at INTO sub_active, sub_expires
  FROM public.user_subscriptions s
  WHERE s.user_id = p_user_id;

  IF FOUND THEN
    IF sub_active IS NOT TRUE THEN
      RETURN 'free';
    END IF;
    IF sub_expires IS NOT NULL AND sub_expires <= now() THEN
      RETURN 'free';
    END IF;
  END IF;

  RETURN 'premium';
END;
$$;

REVOKE ALL ON FUNCTION public.scan_tier_for_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.scan_tier_for_user(uuid) TO service_role;
