/*
  Side-by-side restaurant comparison from existing aggregates.
  Typical price, calories per dollar, and shared-dish prices honor
  hidden authors, the viewer's blocks, and the per-diner receipt cap.
  Stored scores stay the same public aggregates the restaurant page uses.
  The payload never includes receipt ids, user ids, or private profile columns.
  Restaurant typical price and calories per dollar stay hidden until the
  priced sample reaches dish_search_min_samples(), so one receipt cannot
  reveal one diner's spend. Receipt lookups compare restaurant_key and
  city_key directly so the restaurant/city index is used.
*/

CREATE OR REPLACE FUNCTION public.compare_restaurant_limit()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 3;
$$;

REVOKE ALL ON FUNCTION public.compare_restaurant_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compare_restaurant_limit() TO service_role;

CREATE OR REPLACE FUNCTION public.compare_shared_dish_limit()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 8;
$$;

REVOKE ALL ON FUNCTION public.compare_shared_dish_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compare_shared_dish_limit() TO service_role;

CREATE OR REPLACE FUNCTION public.compare_restaurants(
  p_restaurants text[],
  p_cities text[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_blocked uuid[] := public.viewer_blocked_ids();
  v_receipt_cap integer := public.bitter_user_receipt_cap();
  v_limit integer := public.compare_restaurant_limit();
  v_dish_limit integer := public.compare_shared_dish_limit();
  v_week date := public.bitter_utc_week_start(now());
  v_lookback date := (public.bitter_utc_week_start(now()) - 28);
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('restaurants', '[]'::jsonb, 'shared_dishes', '[]'::jsonb);
  END IF;

  RETURN (
    WITH requested AS (
      SELECT
        public.restaurant_key(left(trim(COALESCE(name, '')), 80)) AS restaurant_key,
        public.city_key(left(trim(COALESCE(city, '')), 80)) AS city_key,
        left(trim(COALESCE(name, '')), 80) AS restaurant_name,
        left(trim(COALESCE(city, '')), 80) AS city,
        ord
      FROM unnest(
        COALESCE(p_restaurants, ARRAY[]::text[]),
        COALESCE(p_cities, ARRAY[]::text[])
      ) WITH ORDINALITY AS t(name, city, ord)
      WHERE public.restaurant_key(left(trim(COALESCE(name, '')), 80)) <> ''
        AND public.city_key(left(trim(COALESCE(city, '')), 80)) <> ''
    ),
    deduped AS (
      SELECT DISTINCT ON (restaurant_key, city_key)
        restaurant_key,
        city_key,
        restaurant_name,
        city,
        ord
      FROM requested
      ORDER BY restaurant_key, city_key, ord
    ),
    picked AS (
      SELECT *
      FROM deduped
      ORDER BY ord
      LIMIT v_limit
    ),
    capped_receipts AS (
      SELECT
        ranked.restaurant_key,
        ranked.city_key,
        ranked.total,
        ranked.total_calories
      FROM (
        SELECT
          r.restaurant_key AS restaurant_key,
          r.city_key AS city_key,
          r.total,
          r.total_calories,
          ROW_NUMBER() OVER (
            PARTITION BY r.user_id, r.restaurant_key, r.city_key
            ORDER BY r.created_at DESC, r.id
          ) AS user_rank
        FROM public.receipts r
        JOIN picked p
          ON p.restaurant_key = r.restaurant_key
         AND p.city_key = r.city_key
        WHERE r.total > 0
          AND NOT public.is_user_hidden(r.user_id)
          AND NOT (r.user_id = ANY (v_blocked))
      ) ranked
      WHERE ranked.user_rank <= v_receipt_cap
    ),
    receipt_stats AS (
      SELECT
        cr.restaurant_key,
        cr.city_key,
        CASE
          WHEN COUNT(*) >= public.dish_search_min_samples()
            THEN percentile_cont(0.5) WITHIN GROUP (ORDER BY cr.total)
          ELSE NULL
        END AS typical_price,
        CASE
          WHEN COUNT(*) >= public.dish_search_min_samples() AND COALESCE(SUM(cr.total), 0) > 0
            THEN ROUND((SUM(COALESCE(cr.total_calories, 0))::numeric / SUM(cr.total)), 1)
          ELSE NULL
        END AS calories_per_dollar,
        COUNT(*)::integer AS priced_sample_count
      FROM capped_receipts cr
      GROUP BY cr.restaurant_key, cr.city_key
    ),
    scores AS (
      SELECT
        p.ord,
        p.restaurant_key,
        p.city_key,
        COALESCE(NULLIF(s.restaurant_name, ''), p.restaurant_name) AS restaurant_name,
        COALESCE(NULLIF(s.city, ''), p.city) AS city,
        s.score,
        s.band,
        s.confidence,
        s.sample_count,
        s.taste_score,
        s.quality_score,
        s.value_score,
        rs.typical_price,
        rs.calories_per_dollar,
        COALESCE(rs.priced_sample_count, 0) AS priced_sample_count,
        (
          SELECT w.score
          FROM public.restaurant_bitter_score_weeks w
          WHERE w.restaurant_key = p.restaurant_key
            AND w.city_key = p.city_key
            AND w.week_start = v_lookback
        ) AS score_four_weeks_ago,
        (
          SELECT COALESCE(
            jsonb_agg(week_score ORDER BY week_start),
            '[]'::jsonb
          )
          FROM (
            SELECT
              gs.week_start,
              w.score AS week_score
            FROM generate_series(v_week - 49, v_week, interval '7 days') AS gs(week_start)
            LEFT JOIN public.restaurant_bitter_score_weeks w
              ON w.restaurant_key = p.restaurant_key
             AND w.city_key = p.city_key
             AND w.week_start = gs.week_start::date
          ) weeks
        ) AS sparkline
      FROM picked p
      LEFT JOIN public.restaurant_bitter_scores s
        ON s.restaurant_key = p.restaurant_key
       AND s.city_key = p.city_key
      LEFT JOIN receipt_stats rs
        ON rs.restaurant_key = p.restaurant_key
       AND rs.city_key = p.city_key
    ),
    capped_lines AS (
      SELECT
        ranked.restaurant_key,
        ranked.city_key,
        ranked.item_key,
        ranked.item_name,
        ranked.price,
        ranked.calories
      FROM (
        SELECT
          r.restaurant_key AS restaurant_key,
          r.city_key AS city_key,
          public.item_key(li.item_name) AS item_key,
          li.item_name,
          li.price,
          li.calories,
          ROW_NUMBER() OVER (
            PARTITION BY
              r.user_id,
              r.restaurant_key,
              r.city_key,
              public.item_key(li.item_name)
            ORDER BY r.created_at DESC, r.id, li.id
          ) AS user_rank
        FROM public.line_items li
        JOIN public.receipts r ON r.id = li.receipt_id
        JOIN picked p
          ON p.restaurant_key = r.restaurant_key
         AND p.city_key = r.city_key
        WHERE r.total > 0
          AND NOT public.is_user_hidden(r.user_id)
          AND NOT (r.user_id = ANY (v_blocked))
          AND public.item_key(li.item_name) <> ''
      ) ranked
      WHERE ranked.user_rank <= v_receipt_cap
    ),
    dish_live AS (
      SELECT
        cl.restaurant_key,
        cl.city_key,
        cl.item_key,
        MAX(cl.item_name) AS item_name,
        public.city_dish_median(ARRAY_AGG(cl.price) FILTER (WHERE cl.price IS NOT NULL AND cl.price > 0)) AS typical_price,
        ROUND(public.city_dish_median(ARRAY_AGG(cl.calories::numeric) FILTER (WHERE cl.calories IS NOT NULL AND cl.calories >= 0)))::integer AS typical_calories,
        COUNT(*)::integer AS sample_count
      FROM capped_lines cl
      GROUP BY cl.restaurant_key, cl.city_key, cl.item_key
    ),
    shared_keys AS (
      SELECT
        d.item_key,
        MAX(d.item_name) AS item_name,
        COUNT(*)::integer AS restaurant_count
      FROM dish_live d
      WHERE d.sample_count >= 2
      GROUP BY d.item_key
      HAVING COUNT(*) >= 2
      ORDER BY COUNT(*) DESC, MAX(d.item_name)
      LIMIT v_dish_limit
    ),
    shared_spots AS (
      SELECT
        sk.item_key,
        COALESCE(NULLIF(MAX(sk.item_name), ''), sk.item_key) AS item_name,
        jsonb_agg(
          jsonb_build_object(
            'restaurant_key', d.restaurant_key,
            'city_key', d.city_key,
            'typical_price', d.typical_price,
            'typical_calories', d.typical_calories,
            'calories_per_dollar',
              CASE
                WHEN d.typical_price IS NOT NULL AND d.typical_price > 0 AND d.typical_calories IS NOT NULL
                  THEN ROUND((d.typical_calories::numeric / d.typical_price), 1)
                ELSE NULL
              END,
            'score', ib.score,
            'band', ib.band,
            'confidence', ib.confidence,
            'sample_count', d.sample_count
          )
          ORDER BY p.ord
        ) AS spots
      FROM shared_keys sk
      JOIN dish_live d ON d.item_key = sk.item_key
      JOIN picked p
        ON p.restaurant_key = d.restaurant_key
       AND p.city_key = d.city_key
      LEFT JOIN public.item_bitter_scores ib
        ON ib.restaurant_key = d.restaurant_key
       AND ib.city_key = d.city_key
       AND ib.item_key = d.item_key
      GROUP BY sk.item_key
    )
    SELECT jsonb_build_object(
      'restaurants', COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'restaurant_key', s.restaurant_key,
              'city_key', s.city_key,
              'restaurant_name', s.restaurant_name,
              'city', s.city,
              'score', s.score,
              'band', s.band,
              'confidence', s.confidence,
              'sample_count', s.sample_count,
              'taste_score', s.taste_score,
              'quality_score', s.quality_score,
              'value_score', s.value_score,
              'typical_price', s.typical_price,
              'calories_per_dollar', s.calories_per_dollar,
              'priced_sample_count', s.priced_sample_count,
              'score_delta',
                CASE
                  WHEN s.score IS NULL OR s.score_four_weeks_ago IS NULL THEN NULL
                  ELSE ROUND((s.score - s.score_four_weeks_ago)::numeric, 1)
                END,
              'sparkline', s.sparkline
            )
            ORDER BY s.ord
          )
          FROM scores s
        ),
        '[]'::jsonb
      ),
      'shared_dishes', COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'item_key', sd.item_key,
              'item_name', sd.item_name,
              'spots', sd.spots
            )
            ORDER BY sd.item_name
          )
          FROM shared_spots sd
        ),
        '[]'::jsonb
      )
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.compare_restaurants(text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compare_restaurants(text[], text[]) TO authenticated, service_role;
