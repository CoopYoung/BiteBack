/*
  Best-value meals on monthly insights skip poor calories-per-dollar scores.
  The cutoff matches SCORE_FAIR_MIN (50): meals under 50 cal/$ are Poor Value
  and do not belong on a best-value list.

  get_my_monthly_insights stays SECURITY DEFINER, pins search_path, and
  remains executable by authenticated only.
*/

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
      AND COALESCE(r.calories_per_dollar, 0) >= 50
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

REVOKE ALL ON FUNCTION public.get_my_monthly_insights(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_monthly_insights(date) TO authenticated, service_role;
