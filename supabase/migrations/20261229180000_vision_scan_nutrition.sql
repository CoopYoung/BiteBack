/*
  Vision receipt scans and USDA calorie lookup.

  scan_daily_counts caps each diner at 30 receipt scans per UTC day.
  nutrition_lookups caches USDA FoodData Central matches by normalized
  item name so repeat dishes do not spend quota.

  Clients cannot write either table. The scan-receipt and nutrition-lookup
  Edge Functions use the service role after they verify the caller's JWT.
  A signed-in diner may read only their own scan count. Authenticated
  diners may read the nutrition cache. Anon has no access.

  consume_scan_quota(user) and the cache helpers are SECURITY DEFINER,
  pin search_path, and are executable only by service_role.
*/

CREATE TABLE IF NOT EXISTS public.scan_daily_counts (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  scan_day DATE NOT NULL,
  scan_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scan_day),
  CONSTRAINT scan_daily_counts_count_nonnegative CHECK (scan_count >= 0),
  CONSTRAINT scan_daily_counts_count_cap CHECK (scan_count <= 30)
);

CREATE INDEX IF NOT EXISTS scan_daily_counts_day_idx
  ON public.scan_daily_counts (scan_day);

ALTER TABLE public.scan_daily_counts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scan_daily_counts_select_own ON public.scan_daily_counts;
CREATE POLICY scan_daily_counts_select_own
  ON public.scan_daily_counts
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.scan_daily_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.scan_daily_counts TO authenticated;
GRANT ALL ON TABLE public.scan_daily_counts TO service_role;

CREATE TABLE IF NOT EXISTS public.nutrition_lookups (
  normalized_name TEXT PRIMARY KEY,
  food_description TEXT NOT NULL,
  fdc_id INTEGER,
  calories_per_serving NUMERIC(10, 2) NOT NULL,
  protein_g NUMERIC(10, 2),
  carbs_g NUMERIC(10, 2),
  fat_g NUMERIC(10, 2),
  data_type TEXT,
  confidence TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT nutrition_lookups_name_len CHECK (char_length(normalized_name) BETWEEN 1 AND 80),
  CONSTRAINT nutrition_lookups_description_len CHECK (char_length(food_description) BETWEEN 1 AND 200),
  CONSTRAINT nutrition_lookups_calories_nonnegative CHECK (calories_per_serving >= 0),
  CONSTRAINT nutrition_lookups_confidence_check CHECK (confidence IN ('high', 'medium', 'low')),
  CONSTRAINT nutrition_lookups_data_type_len CHECK (data_type IS NULL OR char_length(data_type) <= 40)
);

ALTER TABLE public.nutrition_lookups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nutrition_lookups_select_authenticated ON public.nutrition_lookups;
CREATE POLICY nutrition_lookups_select_authenticated
  ON public.nutrition_lookups
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE public.nutrition_lookups FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.nutrition_lookups TO authenticated;
GRANT ALL ON TABLE public.nutrition_lookups TO service_role;

CREATE OR REPLACE FUNCTION public.scan_daily_cap()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 30;
$$;

CREATE OR REPLACE FUNCTION public.consume_scan_quota(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  today date := (timezone('utc', now()))::date;
  used integer;
  cap integer := public.scan_daily_cap();
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'consume_scan_quota is limited to service_role';
  END IF;

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'missing user';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_user_id::text),
    pg_catalog.hashtext('scan_quota')
  );

  INSERT INTO public.scan_daily_counts (user_id, scan_day, scan_count)
  VALUES (p_user_id, today, 0)
  ON CONFLICT (user_id, scan_day) DO NOTHING;

  SELECT scan_count INTO used
  FROM public.scan_daily_counts
  WHERE user_id = p_user_id AND scan_day = today
  FOR UPDATE;

  IF used >= cap THEN
    RAISE EXCEPTION 'Too many scans today. Try again tomorrow.';
  END IF;

  UPDATE public.scan_daily_counts
  SET scan_count = scan_count + 1,
      updated_at = now()
  WHERE user_id = p_user_id AND scan_day = today
  RETURNING scan_count INTO used;

  DELETE FROM public.scan_daily_counts
  WHERE scan_day < today - 7;

  RETURN cap - used;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_nutrition_lookup(
  p_normalized_name text,
  p_food_description text,
  p_fdc_id integer,
  p_calories_per_serving numeric,
  p_protein_g numeric,
  p_carbs_g numeric,
  p_fat_g numeric,
  p_data_type text,
  p_confidence text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  stored_name text;
  stored_description text;
  stored_confidence text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'upsert_nutrition_lookup is limited to service_role';
  END IF;

  stored_name := left(lower(btrim(regexp_replace(coalesce(p_normalized_name, ''), '\s+', ' ', 'g'))), 80);
  stored_description := left(btrim(coalesce(p_food_description, '')), 200);
  stored_confidence := lower(btrim(coalesce(p_confidence, '')));

  IF stored_name = '' OR stored_description = '' THEN
    RAISE EXCEPTION 'nutrition lookup is missing a name';
  END IF;
  IF stored_confidence NOT IN ('high', 'medium', 'low') THEN
    stored_confidence := 'low';
  END IF;
  IF p_calories_per_serving IS NULL OR p_calories_per_serving < 0 THEN
    RAISE EXCEPTION 'nutrition lookup is missing calories';
  END IF;

  INSERT INTO public.nutrition_lookups (
    normalized_name,
    food_description,
    fdc_id,
    calories_per_serving,
    protein_g,
    carbs_g,
    fat_g,
    data_type,
    confidence,
    updated_at
  ) VALUES (
    stored_name,
    stored_description,
    p_fdc_id,
    round(p_calories_per_serving::numeric, 2),
    p_protein_g,
    p_carbs_g,
    p_fat_g,
    left(nullif(btrim(coalesce(p_data_type, '')), ''), 40),
    stored_confidence,
    now()
  )
  ON CONFLICT (normalized_name) DO UPDATE SET
    food_description = EXCLUDED.food_description,
    fdc_id = EXCLUDED.fdc_id,
    calories_per_serving = EXCLUDED.calories_per_serving,
    protein_g = EXCLUDED.protein_g,
    carbs_g = EXCLUDED.carbs_g,
    fat_g = EXCLUDED.fat_g,
    data_type = EXCLUDED.data_type,
    confidence = EXCLUDED.confidence,
    updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.scan_daily_cap() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_scan_quota(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_nutrition_lookup(text, text, integer, numeric, numeric, numeric, numeric, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.scan_daily_cap() TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_scan_quota(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_nutrition_lookup(text, text, integer, numeric, numeric, numeric, numeric, text, text) TO service_role;
