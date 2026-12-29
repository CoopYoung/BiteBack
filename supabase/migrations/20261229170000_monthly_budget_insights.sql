/*
  Optional monthly food budget and owner-only monthly insights.

  user_budgets is private. RLS lets a diner read only their own row.
  Writes go through set_my_monthly_budget(), which uses auth.uid() and
  ignores any client-supplied user id. The amount must be positive and
  at most 100000, in the same dollar units the rest of the app formats.

  get_my_monthly_insights(month) is SECURITY DEFINER, pins search_path,
  and reads only auth.uid()'s scored receipts. Drafts (total not greater
  than 0) are skipped. Month bounds use the diner's local calendar:
  COALESCE(receipt_date, created_at AT TIME ZONE own_time_zone()).
  Pace projection, crowd-median savings (per-unit gap times quantity), Bitter Scale average, and the
  top three meals are all computed here so the client cannot invent them.

  EXECUTE is granted only to authenticated for the two client RPCs.
*/

CREATE TABLE IF NOT EXISTS public.user_budgets (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  monthly_amount NUMERIC(10, 2) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT user_budgets_monthly_amount_positive CHECK (monthly_amount > 0),
  CONSTRAINT user_budgets_monthly_amount_max CHECK (monthly_amount <= 100000)
);

ALTER TABLE public.user_budgets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own monthly budget"
  ON public.user_budgets FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.user_budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_budgets TO authenticated;
GRANT ALL ON TABLE public.user_budgets TO service_role;

CREATE OR REPLACE FUNCTION public.monthly_budget_max()
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 100000::numeric;
$$;

CREATE OR REPLACE FUNCTION public.clamp_median_savings(p_median numeric, p_price numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_median IS NULL OR p_median <= 0 OR p_price IS NULL THEN 0
    ELSE GREATEST(-p_median, LEAST(p_median, p_median - p_price))
  END;
$$;

CREATE OR REPLACE FUNCTION public.set_my_monthly_budget(p_amount numeric)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  stored numeric;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_amount IS NULL THEN
    DELETE FROM public.user_budgets WHERE user_id = diner;
    RETURN NULL;
  END IF;

  stored := ROUND(p_amount, 2);
  IF stored <= 0 OR stored > public.monthly_budget_max() THEN
    RAISE EXCEPTION 'invalid monthly budget';
  END IF;

  INSERT INTO public.user_budgets (user_id, monthly_amount, updated_at)
  VALUES (diner, stored, now())
  ON CONFLICT (user_id) DO UPDATE
    SET monthly_amount = EXCLUDED.monthly_amount,
        updated_at = now();

  RETURN stored;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_monthly_insights(p_month date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  zone text;
  local_today date;
  month_start date;
  next_month date;
  month_length integer;
  elapsed integer;
  budget numeric;
  spent numeric := 0;
  calories numeric := 0;
  receipt_count integer := 0;
  projected numeric := 0;
  avg_score numeric := 0;
  avg_bitter numeric;
  saved numeric := 0;
  top_meals jsonb := '[]'::jsonb;
  current_month date;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  zone := public.own_time_zone();
  local_today := (now() AT TIME ZONE zone)::date;
  current_month := date_trunc('month', local_today)::date;
  month_start := date_trunc('month', COALESCE(p_month, local_today))::date;
  next_month := (month_start + INTERVAL '1 month')::date;
  month_length := (next_month - month_start);

  IF month_start > current_month THEN
    RAISE EXCEPTION 'invalid insights month';
  END IF;
  IF month_start < (current_month - INTERVAL '24 months')::date THEN
    RAISE EXCEPTION 'invalid insights month';
  END IF;

  IF month_start < current_month THEN
    elapsed := month_length;
  ELSIF month_start > current_month THEN
    elapsed := 0;
  ELSE
    elapsed := EXTRACT(DAY FROM local_today)::integer;
  END IF;

  SELECT monthly_amount INTO budget
  FROM public.user_budgets
  WHERE user_id = diner;

  WITH month_receipts AS (
    SELECT
      r.id,
      r.restaurant_name,
      r.restaurant_key,
      r.city_key,
      r.total,
      r.total_calories,
      r.calories_per_dollar,
      r.created_at
    FROM public.receipts r
    WHERE r.user_id = diner
      AND r.total > 0
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) >= month_start
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) < next_month
  )
  SELECT
    COALESCE(SUM(total), 0),
    COALESCE(SUM(total_calories), 0),
    COUNT(*)::integer
  INTO spent, calories, receipt_count
  FROM month_receipts;

  IF spent > 0 THEN
    avg_score := calories / spent;
  END IF;

  IF elapsed > 0 AND month_length > 0 AND spent > 0 THEN
    IF elapsed >= month_length THEN
      projected := spent;
    ELSE
      projected := (spent / elapsed) * month_length;
    END IF;
  END IF;

  WITH month_receipts AS (
    SELECT r.id, r.restaurant_key, r.city_key
    FROM public.receipts r
    WHERE r.user_id = diner
      AND r.total > 0
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) >= month_start
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) < next_month
  ),
  places AS (
    SELECT DISTINCT restaurant_key, city_key
    FROM month_receipts
  )
  SELECT AVG(s.score)
  INTO avg_bitter
  FROM places p
  JOIN public.restaurant_bitter_scores s
    ON s.restaurant_key = p.restaurant_key
   AND s.city_key = p.city_key;

  WITH month_receipts AS (
    SELECT r.id, r.restaurant_key, r.city_key
    FROM public.receipts r
    WHERE r.user_id = diner
      AND r.total > 0
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) >= month_start
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) < next_month
  )
  SELECT COALESCE(SUM(public.clamp_median_savings(m.median_price, li.price) * GREATEST(COALESCE(li.quantity, 1), 0)), 0)
  INTO saved
  FROM month_receipts r
  JOIN public.line_items li ON li.receipt_id = r.id
  JOIN public.item_medians m
    ON m.item_name = LOWER(TRIM(COALESCE(li.item_name, '')))
   AND m.restaurant_key = r.restaurant_key
   AND m.city_key = r.city_key
  WHERE m.median_price IS NOT NULL
    AND m.median_price > 0;

  WITH month_receipts AS (
    SELECT
      r.id,
      r.restaurant_name,
      r.total,
      r.calories_per_dollar,
      r.created_at
    FROM public.receipts r
    WHERE r.user_id = diner
      AND r.total > 0
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) >= month_start
      AND COALESCE(
        r.receipt_date,
        (r.created_at AT TIME ZONE zone)::date
      ) < next_month
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', ranked.id,
        'restaurant_name', ranked.restaurant_name,
        'calories_per_dollar', ranked.calories_per_dollar,
        'total', ranked.total
      )
      ORDER BY ranked.calories_per_dollar DESC NULLS LAST, ranked.created_at DESC, ranked.id DESC
    ),
    '[]'::jsonb
  )
  INTO top_meals
  FROM (
    SELECT *
    FROM month_receipts
    ORDER BY calories_per_dollar DESC NULLS LAST, created_at DESC, id DESC
    LIMIT 3
  ) ranked;

  RETURN jsonb_build_object(
    'month', month_start,
    'time_zone', zone,
    'budget', budget,
    'spent', spent,
    'projected_spend', projected,
    'days_elapsed', elapsed,
    'days_in_month', month_length,
    'receipt_count', receipt_count,
    'avg_calories_per_dollar', avg_score,
    'avg_bitter_scale', avg_bitter,
    'saved_vs_median', saved,
    'top_meals', top_meals
  );
END;
$$;

REVOKE ALL ON FUNCTION public.monthly_budget_max() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clamp_median_savings(numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_my_monthly_budget(numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_monthly_insights(date) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.monthly_budget_max() TO service_role;
GRANT EXECUTE ON FUNCTION public.clamp_median_savings(numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_my_monthly_budget(numeric) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_monthly_insights(date) TO authenticated, service_role;
