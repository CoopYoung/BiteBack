/*
  Receipt vision scans and USDA nutrition lookup support.

  Clients never write these tables. Edge functions use the service role.
  get_my_scan_quota() is the owner-only read of today's scan usage.
  Premium comes from users.is_premium, never from a client flag.

  Caps default to free 10, premium 100, global 2000. The edge function
  copies VISION_FREE_DAILY_CAP, VISION_PREMIUM_DAILY_CAP, and
  VISION_DAILY_GLOBAL_CAP into scan_quota_settings with the service role.
*/

CREATE TABLE IF NOT EXISTS public.scan_quota_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  free_daily_cap INTEGER NOT NULL DEFAULT 10 CHECK (free_daily_cap >= 0),
  premium_daily_cap INTEGER NOT NULL DEFAULT 100 CHECK (premium_daily_cap >= 0),
  global_daily_cap INTEGER NOT NULL DEFAULT 2000 CHECK (global_daily_cap >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.scan_quota_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.receipt_scan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS receipt_scan_events_user_created_idx
  ON public.receipt_scan_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS receipt_scan_events_created_idx
  ON public.receipt_scan_events (created_at DESC);

CREATE TABLE IF NOT EXISTS public.receipt_scan_global_daily (
  day DATE PRIMARY KEY,
  scan_count INTEGER NOT NULL DEFAULT 0 CHECK (scan_count >= 0)
);

CREATE TABLE IF NOT EXISTS public.receipt_scan_cache (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  image_hash TEXT NOT NULL,
  result JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, image_hash),
  CONSTRAINT receipt_scan_cache_hash_len CHECK (char_length(image_hash) BETWEEN 8 AND 128)
);

CREATE TABLE IF NOT EXISTS public.nutrition_lookup_cache (
  normalized_name TEXT PRIMARY KEY,
  food_description TEXT NOT NULL,
  fdc_id INTEGER,
  kcal_per_serving NUMERIC NOT NULL CHECK (kcal_per_serving >= 0),
  confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  data_type TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT nutrition_lookup_cache_name_len CHECK (char_length(normalized_name) BETWEEN 1 AND 80)
);

ALTER TABLE public.scan_quota_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_scan_global_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_scan_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nutrition_lookup_cache ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.scan_quota_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.receipt_scan_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.receipt_scan_global_daily FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.receipt_scan_cache FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.nutrition_lookup_cache FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE public.scan_quota_settings TO service_role;
GRANT ALL ON TABLE public.receipt_scan_events TO service_role;
GRANT ALL ON TABLE public.receipt_scan_global_daily TO service_role;
GRANT ALL ON TABLE public.receipt_scan_cache TO service_role;
GRANT ALL ON TABLE public.nutrition_lookup_cache TO service_role;

CREATE OR REPLACE FUNCTION public.scan_quota_caps()
RETURNS public.scan_quota_settings
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT *
  FROM public.scan_quota_settings
  WHERE id = 1;
$$;

CREATE OR REPLACE FUNCTION public.scan_tier_for_user(p_user_id uuid)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  premium BOOLEAN;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 'free';
  END IF;
  SELECT COALESCE(is_premium, false) INTO premium
  FROM public.users
  WHERE id = p_user_id;
  IF premium IS TRUE THEN
    RETURN 'premium';
  END IF;
  RETURN 'free';
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_scan_quota()
RETURNS TABLE (
  scans_used INTEGER,
  scans_remaining INTEGER,
  daily_cap INTEGER,
  tier TEXT,
  global_remaining INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner UUID;
  settings public.scan_quota_settings;
  user_tier TEXT;
  cap INTEGER;
  used INTEGER;
  global_used INTEGER;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO settings FROM public.scan_quota_caps();
  IF settings.id IS NULL THEN
    settings.free_daily_cap := 10;
    settings.premium_daily_cap := 100;
    settings.global_daily_cap := 2000;
  END IF;

  user_tier := public.scan_tier_for_user(diner);
  cap := CASE WHEN user_tier = 'premium' THEN settings.premium_daily_cap ELSE settings.free_daily_cap END;

  SELECT count(*)::INTEGER INTO used
  FROM public.receipt_scan_events
  WHERE user_id = diner
    AND created_at >= date_trunc('day', timezone('utc', now()));

  SELECT COALESCE(scan_count, 0) INTO global_used
  FROM public.receipt_scan_global_daily
  WHERE day = (timezone('utc', now()))::date;
  IF global_used IS NULL THEN
    global_used := 0;
  END IF;

  scans_used := used;
  daily_cap := cap;
  scans_remaining := GREATEST(cap - used, 0);
  tier := user_tier;
  global_remaining := GREATEST(settings.global_daily_cap - global_used, 0);
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_receipt_scan(p_user_id uuid)
RETURNS TABLE (
  allowed BOOLEAN,
  reason TEXT,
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
  global_used INTEGER;
  today DATE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'consume_receipt_scan is limited to service_role';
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

  SELECT * INTO settings FROM public.scan_quota_caps();
  IF settings.id IS NULL THEN
    settings.free_daily_cap := 10;
    settings.premium_daily_cap := 100;
    settings.global_daily_cap := 2000;
  END IF;

  user_tier := public.scan_tier_for_user(p_user_id);
  cap := CASE WHEN user_tier = 'premium' THEN settings.premium_daily_cap ELSE settings.free_daily_cap END;

  INSERT INTO public.receipt_scan_global_daily (day, scan_count)
  VALUES (today, 0)
  ON CONFLICT (day) DO NOTHING;

  SELECT scan_count INTO global_used
  FROM public.receipt_scan_global_daily
  WHERE day = today
  FOR UPDATE;

  SELECT count(*)::INTEGER INTO used
  FROM public.receipt_scan_events
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('day', timezone('utc', now()));

  IF global_used >= settings.global_daily_cap THEN
    allowed := false;
    reason := 'busy';
    scans_used := used;
    daily_cap := cap;
    scans_remaining := GREATEST(cap - used, 0);
    tier := user_tier;
    RETURN NEXT;
    RETURN;
  END IF;

  IF used >= cap THEN
    allowed := false;
    reason := 'limit';
    scans_used := used;
    daily_cap := cap;
    scans_remaining := 0;
    tier := user_tier;
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO public.receipt_scan_events (user_id) VALUES (p_user_id);
  UPDATE public.receipt_scan_global_daily
  SET scan_count = scan_count + 1
  WHERE day = today;

  used := used + 1;
  allowed := true;
  reason := 'ok';
  scans_used := used;
  daily_cap := cap;
  scans_remaining := GREATEST(cap - used, 0);
  tier := user_tier;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_scan_quota_settings(
  p_free_daily_cap INTEGER,
  p_premium_daily_cap INTEGER,
  p_global_daily_cap INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'sync_scan_quota_settings is limited to service_role';
  END IF;

  INSERT INTO public.scan_quota_settings (id, free_daily_cap, premium_daily_cap, global_daily_cap, updated_at)
  VALUES (
    1,
    GREATEST(COALESCE(p_free_daily_cap, 10), 0),
    GREATEST(COALESCE(p_premium_daily_cap, 100), 0),
    GREATEST(COALESCE(p_global_daily_cap, 2000), 0),
    now()
  )
  ON CONFLICT (id) DO UPDATE
  SET free_daily_cap = EXCLUDED.free_daily_cap,
      premium_daily_cap = EXCLUDED.premium_daily_cap,
      global_daily_cap = EXCLUDED.global_daily_cap,
      updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.scan_quota_caps() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.scan_tier_for_user(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_receipt_scan(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_scan_quota_settings(integer, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_scan_quota() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.scan_quota_caps() TO service_role;
GRANT EXECUTE ON FUNCTION public.scan_tier_for_user(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_receipt_scan(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_scan_quota_settings(integer, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_scan_quota() TO authenticated, service_role;
