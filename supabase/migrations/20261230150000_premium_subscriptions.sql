/*
  Premium checkout records. users.is_premium stays locked to service_role.
  The owner can read a minimal subscription row. Clients cannot write it.
  Webhook event ids are server-only and make RevenueCat delivery idempotent.
  No receipts, tokens, or payment details are stored.
*/

CREATE TABLE public.user_subscriptions (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  entitlement text NOT NULL DEFAULT 'premium',
  is_active boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  store text,
  environment text,
  last_event_id text,
  last_event_type text,
  last_event_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_subscriptions_entitlement_len
    CHECK (char_length(entitlement) BETWEEN 1 AND 64),
  CONSTRAINT user_subscriptions_store_len
    CHECK (store IS NULL OR char_length(store) BETWEEN 1 AND 32),
  CONSTRAINT user_subscriptions_environment
    CHECK (environment IS NULL OR environment IN ('SANDBOX', 'PRODUCTION')),
  CONSTRAINT user_subscriptions_event_id_len
    CHECK (last_event_id IS NULL OR char_length(last_event_id) BETWEEN 1 AND 128),
  CONSTRAINT user_subscriptions_event_type_len
    CHECK (last_event_type IS NULL OR char_length(last_event_type) BETWEEN 1 AND 64)
);

CREATE TABLE public.revenuecat_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  app_user_id uuid,
  environment text,
  processed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT revenuecat_webhook_events_id_len
    CHECK (char_length(event_id) BETWEEN 1 AND 128),
  CONSTRAINT revenuecat_webhook_events_type_len
    CHECK (char_length(event_type) BETWEEN 1 AND 64),
  CONSTRAINT revenuecat_webhook_events_environment
    CHECK (environment IS NULL OR environment IN ('SANDBOX', 'PRODUCTION'))
);

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.revenuecat_webhook_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.revenuecat_webhook_events FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.user_subscriptions TO authenticated;
GRANT ALL ON TABLE public.user_subscriptions TO service_role;
GRANT ALL ON TABLE public.revenuecat_webhook_events TO service_role;

CREATE POLICY user_subscriptions_owner_select
  ON public.user_subscriptions
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.get_my_subscription()
RETURNS TABLE (
  entitlement text,
  is_active boolean,
  expires_at timestamptz,
  store text,
  environment text,
  last_event_type text,
  last_event_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  RETURN QUERY
  SELECT
    s.entitlement,
    s.is_active,
    s.expires_at,
    s.store,
    s.environment,
    s.last_event_type,
    s.last_event_at
  FROM public.user_subscriptions s
  WHERE s.user_id = diner;
END;
$$;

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
  inserted integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'permission denied';
  END IF;

  INSERT INTO public.revenuecat_webhook_events (
    event_id, event_type, app_user_id, environment
  ) VALUES (
    left(trim(p_event_id), 128),
    left(trim(p_event_type), 64),
    p_app_user_id,
    CASE
      WHEN p_environment IN ('SANDBOX', 'PRODUCTION') THEN p_environment
      ELSE NULL
    END
  )
  ON CONFLICT (event_id) DO NOTHING;

  GET DIAGNOSTICS inserted = ROW_COUNT;
  RETURN inserted > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_premium_entitlement(
  p_user_id uuid,
  p_is_premium boolean,
  p_entitlement text,
  p_expires_at timestamptz,
  p_store text,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_event_at timestamptz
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

  SELECT * INTO current_row
  FROM public.user_subscriptions
  WHERE user_id = p_user_id;

  next_premium := COALESCE(p_is_premium, false);
  next_expires := p_expires_at;

  -- A late EXPIRATION must not undo a later renewal that is still in force.
  IF p_event_type = 'EXPIRATION'
     AND current_row.user_id IS NOT NULL
     AND current_row.expires_at IS NOT NULL
     AND current_row.expires_at > now()
     AND (p_expires_at IS NULL OR current_row.expires_at > p_expires_at) THEN
    next_premium := current_row.is_active;
    next_expires := current_row.expires_at;
  END IF;

  -- Keep access after cancellation until the stored expiration.
  IF p_event_type = 'CANCELLATION' THEN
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

REVOKE ALL ON FUNCTION public.get_my_subscription() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_subscription() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.record_revenuecat_event(text, text, uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_revenuecat_event(text, text, uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.apply_premium_entitlement(
  uuid, boolean, text, timestamptz, text, text, text, text, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_premium_entitlement(
  uuid, boolean, text, timestamptz, text, text, text, text, timestamptz
) TO service_role;
