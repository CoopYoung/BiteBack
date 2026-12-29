/*
  Citywide dish search review fixes.

  search_city_dishes returned +/-Infinity as sort_value for dishes with an
  unknown price or calories-per-dollar. PostgREST serializes numeric Infinity
  as the string "Infinity", the client dropped it and fell back to the score,
  and JSON cannot carry Infinity back as a cursor. Paging by price or value
  then repeated or skipped rows once it reached those dishes. sort_value is
  now NULL for them, and the keyset treats a NULL cursor sort as the
  trailing NULL group.

  city_dish_scores is no longer directly readable by clients. A direct SELECT
  returned the stored aggregates, including blocked diners' prices, calories,
  and samples, which search_city_dishes removes for the viewer. Reads go
  through search_city_dishes.
*/

CREATE OR REPLACE FUNCTION public.search_city_dishes(
  p_city text,
  p_query text,
  p_limit integer DEFAULT 20,
  p_max_price numeric DEFAULT NULL,
  p_min_calories integer DEFAULT NULL,
  p_match_diet boolean DEFAULT false,
  p_seen_days integer DEFAULT NULL,
  p_sort text DEFAULT 'bitter',
  p_cursor_rank integer DEFAULT NULL,
  p_cursor_sort numeric DEFAULT NULL,
  p_cursor_restaurant text DEFAULT NULL,
  p_cursor_item text DEFAULT NULL
)
RETURNS TABLE (
  item_key text,
  item_name text,
  restaurant_key text,
  restaurant_name text,
  city_key text,
  city text,
  typical_price numeric,
  typical_calories integer,
  calories_per_dollar numeric,
  score numeric,
  band text,
  confidence text,
  sample_count integer,
  last_seen_at timestamptz,
  rank_bucket integer,
  sort_value numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city text := public.city_key(p_city);
  v_query text := left(trim(COALESCE(p_query, '')), public.dish_search_query_max());
  v_pattern text := '%' || replace(replace(replace(v_query, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_') || '%';
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), public.dish_search_page_max());
  v_sort text := CASE WHEN p_sort IN ('price', 'value') THEN p_sort ELSE 'bitter' END;
  v_seen integer := CASE WHEN p_seen_days IN (30, 90) THEN p_seen_days ELSE NULL END;
  v_blocked uuid[] := public.viewer_blocked_ids();
  v_diet boolean := COALESCE(p_match_diet, false) AND public.viewer_wants_vegetarian_dishes();
  v_has_blocks boolean := COALESCE(array_length(v_blocked, 1), 0) > 0;
BEGIN
  IF auth.uid() IS NULL OR v_city = '' OR v_query = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT d.*
    FROM public.city_dish_scores d
    WHERE d.city_key = v_city
      AND d.item_key ILIKE v_pattern
  ),
  live AS (
    SELECT
      c.city_key,
      c.restaurant_key,
      c.item_key,
      c.item_name,
      c.restaurant_name,
      c.city,
      CASE
        WHEN NOT v_has_blocks THEN c.typical_price
        ELSE public.city_dish_median(ARRAY_AGG(li.price) FILTER (WHERE li.price IS NOT NULL AND li.price > 0))
      END AS typical_price,
      CASE
        WHEN NOT v_has_blocks THEN c.typical_calories
        ELSE ROUND(public.city_dish_median(ARRAY_AGG(li.calories::numeric) FILTER (WHERE li.calories IS NOT NULL AND li.calories >= 0)))::integer
      END AS typical_calories,
      CASE
        WHEN NOT v_has_blocks THEN c.sample_count
        ELSE COUNT(li.id)::integer
      END AS sample_count,
      CASE
        WHEN NOT v_has_blocks THEN c.last_seen_at
        ELSE MAX(COALESCE(r.receipt_date::timestamp AT TIME ZONE 'UTC', r.created_at))
      END AS last_seen_at,
      c.score,
      c.band,
      c.confidence,
      c.vegetarian_up,
      c.vegetarian_down,
      c.calories_per_dollar
    FROM candidates c
    LEFT JOIN public.receipts r
      ON v_has_blocks
     AND COALESCE(r.city_key, '') = c.city_key
     AND COALESCE(r.restaurant_key, '') = c.restaurant_key
     AND r.total > 0
     AND NOT public.is_user_hidden(r.user_id)
     AND NOT (r.user_id = ANY (v_blocked))
    LEFT JOIN public.line_items li
      ON v_has_blocks
     AND li.receipt_id = r.id
     AND public.item_key(li.item_name) = c.item_key
    GROUP BY
      c.city_key,
      c.restaurant_key,
      c.item_key,
      c.item_name,
      c.restaurant_name,
      c.city,
      c.typical_price,
      c.typical_calories,
      c.sample_count,
      c.last_seen_at,
      c.score,
      c.band,
      c.confidence,
      c.vegetarian_up,
      c.vegetarian_down,
      c.calories_per_dollar
  ),
  ranked AS (
    SELECT
      live.item_key,
      live.item_name,
      live.restaurant_key,
      live.restaurant_name,
      live.city_key,
      live.city,
      live.typical_price,
      live.typical_calories,
      CASE
        WHEN live.typical_price IS NULL OR live.typical_price <= 0 OR live.typical_calories IS NULL THEN NULL
        ELSE live.typical_calories / live.typical_price
      END AS calories_per_dollar,
      live.score,
      live.band,
      CASE
        WHEN v_has_blocks THEN public.bitter_confidence(live.sample_count)
        ELSE live.confidence
      END AS confidence,
      live.sample_count,
      live.last_seen_at,
      CASE
        WHEN live.sample_count >= public.dish_search_rank_min_samples() THEN 1
        ELSE 0
      END AS rank_bucket,
      -- Unknown price or value stays NULL and sorts last (NULLS LAST below).
      -- Infinity cannot cross JSON: PostgREST writes it as the string
      -- "Infinity" and JSON.stringify turns a JS Infinity cursor into null.
      CASE v_sort
        WHEN 'price' THEN live.typical_price
        WHEN 'value' THEN
          CASE
            WHEN live.typical_price IS NULL OR live.typical_price <= 0 OR live.typical_calories IS NULL THEN NULL
            ELSE live.typical_calories / live.typical_price
          END
        ELSE live.score
      END AS sort_value
    FROM live
    WHERE live.sample_count >= public.dish_search_min_samples()
      AND (p_max_price IS NULL OR (live.typical_price IS NOT NULL AND live.typical_price <= p_max_price))
      AND (p_min_calories IS NULL OR (live.typical_calories IS NOT NULL AND live.typical_calories >= p_min_calories))
      AND (
        v_seen IS NULL
        OR (live.last_seen_at IS NOT NULL AND live.last_seen_at >= (now() - make_interval(days => v_seen)))
      )
      AND (
        NOT v_diet
        OR live.vegetarian_up > live.vegetarian_down
      )
  )
  SELECT
    ranked.item_key,
    ranked.item_name,
    ranked.restaurant_key,
    ranked.restaurant_name,
    ranked.city_key,
    ranked.city,
    ranked.typical_price,
    ranked.typical_calories,
    ranked.calories_per_dollar,
    ranked.score,
    ranked.band,
    ranked.confidence,
    ranked.sample_count,
    ranked.last_seen_at,
    ranked.rank_bucket,
    ranked.sort_value
  FROM ranked
  WHERE
    p_cursor_rank IS NULL
    OR ranked.rank_bucket < p_cursor_rank
    OR (
      ranked.rank_bucket = p_cursor_rank
      AND (
        -- A NULL cursor sort means the cursor row itself sorted last
        -- (unknown price or value), so only later rows in that NULL group follow.
        (
          p_cursor_sort IS NOT NULL
          AND ranked.sort_value IS NULL
          AND v_sort IN ('price', 'value')
        )
        OR (v_sort = 'price' AND ranked.sort_value > p_cursor_sort)
        OR (v_sort <> 'price' AND ranked.sort_value < p_cursor_sort)
        OR (
          (
            ranked.sort_value = p_cursor_sort
            OR (p_cursor_sort IS NULL AND ranked.sort_value IS NULL)
          )
          AND (
            ranked.restaurant_key > COALESCE(p_cursor_restaurant, '')
            OR (
              ranked.restaurant_key = COALESCE(p_cursor_restaurant, '')
              AND ranked.item_key > COALESCE(p_cursor_item, '')
            )
          )
        )
      )
    )
  ORDER BY
    ranked.rank_bucket DESC,
    CASE WHEN v_sort = 'price' THEN ranked.sort_value END ASC NULLS LAST,
    CASE WHEN v_sort <> 'price' THEN ranked.sort_value END DESC NULLS LAST,
    ranked.restaurant_key,
    ranked.item_key
  LIMIT v_limit;
END;
$$;


REVOKE ALL ON FUNCTION public.search_city_dishes(
  text, text, integer, numeric, integer, boolean, integer, text, integer, numeric, text, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_city_dishes(
  text, text, integer, numeric, integer, boolean, integer, text, integer, numeric, text, text
) TO authenticated, service_role;

REVOKE SELECT ON TABLE public.city_dish_scores FROM PUBLIC, anon, authenticated;
