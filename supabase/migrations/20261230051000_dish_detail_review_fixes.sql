/*
  Dish detail review fixes.
  Remove item history when the dish has no visible score left.
  Do not return dishes whose only contributors the viewer blocked.
  Use the existing receipt and rating indexes.
  Clients read item history only through get_dish_detail.
*/

DROP POLICY IF EXISTS "Signed-in diners can read item bitter weeks"
  ON public.item_bitter_score_weeks;
REVOKE ALL ON TABLE public.item_bitter_score_weeks FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS item_tag_votes_restaurant_name_idx
  ON public.item_tag_votes (restaurant_name);



CREATE OR REPLACE FUNCTION public.snapshot_item_bitter_week_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.item_bitter_score_weeks (
    restaurant_key,
    city_key,
    item_key,
    week_start,
    score,
    band,
    sample_count
  )
  VALUES (
    NEW.restaurant_key,
    NEW.city_key,
    NEW.item_key,
    public.bitter_utc_week_start(now()),
    NEW.score,
    NEW.band,
    NEW.sample_count
  )
  ON CONFLICT (restaurant_key, city_key, item_key, week_start)
  DO UPDATE SET
    score = EXCLUDED.score,
    band = EXCLUDED.band,
    sample_count = EXCLUDED.sample_count
  WHERE (item_bitter_score_weeks.score,
         item_bitter_score_weeks.band,
         item_bitter_score_weeks.sample_count)
    IS DISTINCT FROM (EXCLUDED.score, EXCLUDED.band, EXCLUDED.sample_count);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.snapshot_item_bitter_score_weeks(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
  week date := public.bitter_utc_week_start(now());
BEGIN
  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
    IF COALESCE(array_length(cities, 1), 0) = 0 THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.item_bitter_score_weeks (
    restaurant_key,
    city_key,
    item_key,
    week_start,
    score,
    band,
    sample_count
  )
  SELECT
    s.restaurant_key,
    s.city_key,
    s.item_key,
    week,
    s.score,
    s.band,
    s.sample_count
  FROM public.item_bitter_scores s
  WHERE NOT scoped OR s.city_key = ANY (cities)
  ON CONFLICT (restaurant_key, city_key, item_key, week_start)
  DO UPDATE SET
    score = EXCLUDED.score,
    band = EXCLUDED.band,
    sample_count = EXCLUDED.sample_count
  WHERE (item_bitter_score_weeks.score,
         item_bitter_score_weeks.band,
         item_bitter_score_weeks.sample_count)
    IS DISTINCT FROM (EXCLUDED.score, EXCLUDED.band, EXCLUDED.sample_count);

  DELETE FROM public.item_bitter_score_weeks w
  WHERE (NOT scoped OR w.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1 FROM public.item_bitter_scores s
      WHERE s.restaurant_key = w.restaurant_key
        AND s.city_key = w.city_key
        AND s.item_key = w.item_key
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  previous jsonb;
  cities text[];
  change record;
  fav record;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(872314, 1);

  IF p_city_keys IS NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(s.restaurant_key, s.city_key, s.band)), '[]'::jsonb)
    INTO previous
    FROM public.restaurant_bitter_scores s
    WHERE EXISTS (
      SELECT 1 FROM public.restaurant_favorites f
      WHERE f.restaurant_key = s.restaurant_key
    );
  ELSE
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;

    SELECT COALESCE(jsonb_agg(jsonb_build_array(s.restaurant_key, s.city_key, s.band)), '[]'::jsonb)
    INTO previous
    FROM public.restaurant_bitter_scores s
    WHERE s.city_key = ANY (cities)
      AND EXISTS (
        SELECT 1 FROM public.restaurant_favorites f
        WHERE f.restaurant_key = s.restaurant_key
      );
  END IF;

  PERFORM public.refresh_bitter_scores_compute(p_city_keys);
  PERFORM public.snapshot_bitter_score_weeks(p_city_keys);

  -- Refresh deletes and recreates item scores. Only remove history after
  -- that rebuild, when the dish no longer has a visible score.
  DELETE FROM public.item_bitter_score_weeks w
  WHERE (p_city_keys IS NULL OR w.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1 FROM public.item_bitter_scores s
      WHERE s.restaurant_key = w.restaurant_key
        AND s.city_key = w.city_key
        AND s.item_key = w.item_key
    );
  PERFORM public.refresh_city_dish_scores(p_city_keys);

  FOR change IN
    SELECT s.restaurant_key, s.restaurant_name, s.city
    FROM jsonb_array_elements(previous) AS old(value)
    JOIN public.restaurant_bitter_scores s
      ON s.restaurant_key = old.value ->> 0
     AND s.city_key = old.value ->> 1
    WHERE s.band IS DISTINCT FROM old.value ->> 2
  LOOP
    FOR fav IN
      SELECT f.user_id
      FROM public.restaurant_favorites f
      WHERE f.restaurant_key = change.restaurant_key
        AND NOT public.is_user_hidden(f.user_id)
        AND public.notification_kind_enabled(f.user_id, 'bitter_trend')
      ORDER BY f.created_at DESC, f.user_id
      LIMIT 500
    LOOP
      PERFORM public.try_insert_notification(
        fav.user_id,
        NULL,
        'bitter_trend',
        NULL,
        change.restaurant_name,
        change.city
      );
    END LOOP;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_dish_detail(
  p_city text,
  p_restaurant text,
  p_item text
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
  price_min numeric,
  price_max numeric,
  calories_min integer,
  calories_max integer,
  calories_per_dollar numeric,
  score numeric,
  band text,
  confidence text,
  sample_count integer,
  taste_avg numeric,
  quality_avg numeric,
  portion_avg numeric,
  would_order_again_pct numeric,
  rating_count integer,
  price_history jsonb,
  bitter_history jsonb,
  tags jsonb,
  similar_dishes jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city text := public.city_key(p_city);
  v_restaurant text := public.restaurant_key(p_restaurant);
  v_item text := public.item_key(p_item);
  v_blocked uuid[] := public.viewer_blocked_ids();
  v_has_blocks boolean := COALESCE(array_length(v_blocked, 1), 0) > 0;
  v_receipt_cap integer := public.bitter_user_receipt_cap();
  v_rating_cap integer := public.bitter_user_rating_cap();
  v_history_weeks integer := public.dish_detail_history_weeks();
  v_bitter_weeks integer := public.dish_detail_bitter_weeks();
  v_similar_limit integer := public.dish_detail_similar_limit();
  v_tag_limit integer := public.dish_detail_tag_limit();
  v_week_floor date := public.bitter_utc_week_start(now()) - ((v_history_weeks - 1) * 7);
  v_bitter_floor date := public.bitter_utc_week_start(now()) - ((v_bitter_weeks - 1) * 7);
BEGIN
  IF auth.uid() IS NULL OR v_city = '' OR v_restaurant = '' OR v_item = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH stored AS (
    SELECT d.*
    FROM public.city_dish_scores d
    WHERE d.city_key = v_city
      AND d.restaurant_key = v_restaurant
      AND d.item_key = v_item
  ),
  bitter AS (
    SELECT s.*
    FROM public.item_bitter_scores s
    WHERE s.city_key = v_city
      AND s.restaurant_key = v_restaurant
      AND s.item_key = v_item
  ),
  capped_lines AS (
    SELECT
      ranked.line_id,
      ranked.item_name,
      ranked.restaurant_name,
      ranked.city,
      ranked.price,
      ranked.calories,
      ranked.seen_at,
      ranked.week_start
    FROM (
      SELECT
        li.id AS line_id,
        li.item_name,
        r.restaurant_name,
        COALESCE(r.location_city, '') AS city,
        li.price,
        li.calories,
        COALESCE(r.receipt_date::timestamp AT TIME ZONE 'UTC', r.created_at) AS seen_at,
        public.bitter_utc_week_start(
          COALESCE(r.receipt_date::timestamp AT TIME ZONE 'UTC', r.created_at)
        ) AS week_start,
        ROW_NUMBER() OVER (
          PARTITION BY r.user_id
          ORDER BY r.created_at DESC, r.id, li.id
        ) AS user_rank
      FROM public.line_items li
      JOIN public.receipts r ON r.id = li.receipt_id
      WHERE r.total > 0
        AND NOT public.is_user_hidden(r.user_id)
        AND NOT (r.user_id = ANY (v_blocked))
        AND r.city_key = v_city
        AND r.restaurant_key = v_restaurant
        AND public.item_key(li.item_name) = v_item
    ) ranked
    WHERE ranked.user_rank <= v_receipt_cap
  ),
  live_price AS (
    SELECT
      public.city_dish_median(ARRAY_AGG(cl.price) FILTER (WHERE cl.price IS NOT NULL AND cl.price > 0)) AS typical_price,
      ROUND(public.city_dish_median(ARRAY_AGG(cl.calories::numeric) FILTER (WHERE cl.calories IS NOT NULL AND cl.calories >= 0)))::integer AS typical_calories,
      MIN(cl.price) FILTER (WHERE cl.price IS NOT NULL AND cl.price > 0) AS price_min,
      MAX(cl.price) FILTER (WHERE cl.price IS NOT NULL AND cl.price > 0) AS price_max,
      MIN(cl.calories) FILTER (WHERE cl.calories IS NOT NULL AND cl.calories >= 0) AS calories_min,
      MAX(cl.calories) FILTER (WHERE cl.calories IS NOT NULL AND cl.calories >= 0) AS calories_max,
      COUNT(cl.line_id)::integer AS line_count,
      MAX(cl.item_name) AS item_name,
      MAX(cl.restaurant_name) AS restaurant_name,
      MAX(cl.city) AS city
    FROM capped_lines cl
  ),
  capped_ratings AS (
    SELECT ranked.*
    FROM (
      SELECT
        mr.taste,
        mr.quality,
        mr.portion,
        mr.would_order_again,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id
          ORDER BY mr.created_at DESC, mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      WHERE mr.item_key = v_item
        AND mr.restaurant_key = v_restaurant
        AND mr.city_key = v_city
        AND NOT mr.score_excluded
        AND NOT public.is_user_hidden(mr.user_id)
        AND NOT (mr.user_id = ANY (v_blocked))
    ) ranked
    WHERE ranked.user_rank <= v_rating_cap
  ),
  rating_stats AS (
    SELECT
      COUNT(*)::integer AS rating_count,
      CASE WHEN COUNT(cr.taste) = 0 THEN NULL ELSE ROUND(AVG(cr.taste)::numeric, 1) END AS taste_avg,
      CASE WHEN COUNT(cr.quality) = 0 THEN NULL ELSE ROUND(AVG(cr.quality)::numeric, 1) END AS quality_avg,
      CASE WHEN COUNT(cr.portion) = 0 THEN NULL ELSE ROUND(AVG(cr.portion)::numeric, 1) END AS portion_avg,
      CASE
        WHEN COUNT(cr.would_order_again) = 0 THEN NULL
        ELSE ROUND(
          (100.0 * COUNT(*) FILTER (WHERE cr.would_order_again IS TRUE)
            / COUNT(cr.would_order_again))::numeric,
          0
        )
      END AS would_order_again_pct
    FROM capped_ratings cr
  ),
  weekly_prices AS (
    SELECT
      cl.week_start,
      public.city_dish_median(ARRAY_AGG(cl.price) FILTER (WHERE cl.price IS NOT NULL AND cl.price > 0)) AS median_price,
      COUNT(*)::integer AS sample_count
    FROM capped_lines cl
    WHERE cl.week_start >= v_week_floor
    GROUP BY cl.week_start
  ),
  price_hist AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'week_start', wp.week_start,
          'median_price', wp.median_price,
          'sample_count', wp.sample_count
        )
        ORDER BY wp.week_start
      ),
      '[]'::jsonb
    ) AS price_history
    FROM weekly_prices wp
  ),
  bitter_hist AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'week_start', w.week_start,
          'score', w.score,
          'band', w.band,
          'sample_count', w.sample_count
        )
        ORDER BY w.week_start
      ),
      '[]'::jsonb
    ) AS bitter_history
    FROM public.item_bitter_score_weeks w
    WHERE w.city_key = v_city
      AND w.restaurant_key = v_restaurant
      AND w.item_key = v_item
      AND w.week_start >= v_bitter_floor
  ),
  tag_votes AS (
    SELECT
      v.tag,
      COUNT(DISTINCT v.user_id) FILTER (WHERE v.vote = 1)::integer AS up_votes,
      COUNT(DISTINCT v.user_id) FILTER (WHERE v.vote = -1)::integer AS down_votes
    FROM public.item_tag_votes v
    WHERE v.restaurant_name = v_restaurant
      AND (
        public.item_key(v.item_name) = v_item
        OR v.item_name = LOWER(REGEXP_REPLACE(TRIM(v_item), '\s+', ' ', 'g'))
      )
      AND NOT public.is_user_hidden(v.user_id)
      AND NOT (v.user_id = ANY (v_blocked))
    GROUP BY v.tag
  ),
  tag_rows AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'tag', t.tag,
          'up_votes', t.up_votes,
          'down_votes', t.down_votes
        )
        ORDER BY (t.up_votes - t.down_votes) DESC, t.up_votes DESC, t.tag
      ),
      '[]'::jsonb
    ) AS tags
    FROM (
      SELECT *
      FROM tag_votes
      WHERE up_votes > 0 OR down_votes > 0
      ORDER BY (up_votes - down_votes) DESC, up_votes DESC, tag
      LIMIT v_tag_limit
    ) t
  ),
  identity AS (
    SELECT
      v_item AS item_key,
      CASE WHEN v_has_blocks THEN COALESCE(NULLIF(lp.item_name, ''), v_item)
        ELSE COALESCE(NULLIF(st.item_name, ''), NULLIF(lp.item_name, ''), v_item)
      END AS item_name,
      v_restaurant AS restaurant_key,
      CASE WHEN v_has_blocks THEN COALESCE(NULLIF(lp.restaurant_name, ''), v_restaurant)
        ELSE COALESCE(NULLIF(st.restaurant_name, ''), NULLIF(b.restaurant_name, ''), NULLIF(lp.restaurant_name, ''), v_restaurant)
      END AS restaurant_name,
      v_city AS city_key,
      CASE WHEN v_has_blocks THEN COALESCE(NULLIF(lp.city, ''), v_city)
        ELSE COALESCE(NULLIF(st.city, ''), NULLIF(b.city, ''), NULLIF(lp.city, ''), v_city)
      END AS city,
      CASE
        WHEN v_has_blocks THEN lp.typical_price
        ELSE COALESCE(st.typical_price, lp.typical_price)
      END AS typical_price,
      CASE
        WHEN v_has_blocks THEN lp.typical_calories
        ELSE COALESCE(st.typical_calories, lp.typical_calories)
      END AS typical_calories,
      lp.price_min,
      lp.price_max,
      lp.calories_min,
      lp.calories_max,
      CASE
        WHEN v_has_blocks THEN GREATEST(COALESCE(lp.line_count, 0), COALESCE(rs.rating_count, 0))
        ELSE COALESCE(st.sample_count, GREATEST(COALESCE(lp.line_count, 0), COALESCE(rs.rating_count, 0)))
      END AS sample_count,
      COALESCE(b.score, st.score) AS score,
      COALESCE(b.band, st.band) AS band,
      CASE
        WHEN v_has_blocks THEN public.bitter_confidence(
          GREATEST(COALESCE(lp.line_count, 0), COALESCE(rs.rating_count, 0))
        )
        ELSE COALESCE(b.confidence, st.confidence, public.bitter_confidence(COALESCE(st.sample_count, lp.line_count, 0)))
      END AS confidence
    FROM live_price lp
    CROSS JOIN rating_stats rs
    LEFT JOIN stored st ON true
    LEFT JOIN bitter b ON true
  ),
  similar_candidates AS (
    SELECT d.*
    FROM public.city_dish_scores d
    WHERE d.city_key = v_city
      AND NOT (d.restaurant_key = v_restaurant AND d.item_key = v_item)
      AND public.dish_names_close(d.item_key, v_item)
  ),
  similar_lines AS (
    SELECT
      ranked.restaurant_key,
      ranked.item_key,
      ranked.line_id,
      ranked.price,
      ranked.calories,
      ranked.item_name,
      ranked.restaurant_name,
      ranked.city
    FROM (
      SELECT
        COALESCE(r.restaurant_key, '') AS restaurant_key,
        public.item_key(li.item_name) AS item_key,
        li.id AS line_id,
        li.price,
        li.calories,
        li.item_name,
        r.restaurant_name,
        r.location_city AS city,
        ROW_NUMBER() OVER (
          PARTITION BY
            r.user_id,
            COALESCE(r.restaurant_key, ''),
            public.item_key(li.item_name)
          ORDER BY r.created_at DESC, r.id, li.id
        ) AS user_rank
      FROM public.line_items li
      JOIN public.receipts r ON r.id = li.receipt_id
      WHERE v_has_blocks
        AND r.total > 0
        AND NOT public.is_user_hidden(r.user_id)
        AND NOT (r.user_id = ANY (v_blocked))
        AND r.city_key = v_city
        AND public.item_key(li.item_name) <> ''
    ) ranked
    WHERE ranked.user_rank <= v_receipt_cap
  ),
  similar_ratings AS (
    SELECT
      ranked.restaurant_key,
      ranked.item_key,
      COUNT(*)::integer AS rating_count
    FROM (
      SELECT
        COALESCE(mr.restaurant_key, '') AS restaurant_key,
        mr.item_key,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id, mr.restaurant_key, mr.city_key, mr.item_key
          ORDER BY mr.created_at DESC, mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      WHERE v_has_blocks
        AND mr.item_key IS NOT NULL
        AND NOT mr.score_excluded
        AND NOT public.is_user_hidden(mr.user_id)
        AND NOT (mr.user_id = ANY (v_blocked))
        AND mr.city_key = v_city
    ) ranked
    WHERE ranked.user_rank <= v_rating_cap
    GROUP BY ranked.restaurant_key, ranked.item_key
  ),
  similar_live AS (
    SELECT
      c.item_key,
      CASE WHEN v_has_blocks THEN COALESCE(MAX(sl.item_name), c.item_key) ELSE c.item_name END AS item_name,
      c.restaurant_key,
      CASE WHEN v_has_blocks THEN COALESCE(MAX(sl.restaurant_name), c.restaurant_key) ELSE c.restaurant_name END AS restaurant_name,
      c.city_key,
      CASE WHEN v_has_blocks THEN COALESCE(MAX(sl.city), c.city_key) ELSE c.city END AS city,
      CASE
        WHEN NOT v_has_blocks THEN c.typical_price
        ELSE public.city_dish_median(ARRAY_AGG(sl.price) FILTER (WHERE sl.price IS NOT NULL AND sl.price > 0))
      END AS typical_price,
      CASE
        WHEN NOT v_has_blocks THEN c.typical_calories
        ELSE ROUND(public.city_dish_median(ARRAY_AGG(sl.calories::numeric) FILTER (WHERE sl.calories IS NOT NULL AND sl.calories >= 0)))::integer
      END AS typical_calories,
      CASE
        WHEN NOT v_has_blocks THEN c.sample_count
        ELSE GREATEST(COUNT(sl.line_id)::integer, COALESCE(MAX(sr.rating_count), 0))
      END AS sample_count,
      c.score,
      c.band
    FROM similar_candidates c
    LEFT JOIN similar_lines sl
      ON v_has_blocks
     AND sl.restaurant_key = c.restaurant_key
     AND sl.item_key = c.item_key
    LEFT JOIN similar_ratings sr
      ON v_has_blocks
     AND sr.restaurant_key = c.restaurant_key
     AND sr.item_key = c.item_key
    GROUP BY
      c.item_key,
      c.item_name,
      c.restaurant_key,
      c.restaurant_name,
      c.city_key,
      c.city,
      c.typical_price,
      c.typical_calories,
      c.sample_count,
      c.score,
      c.band
  ),
  similar_ranked AS (
    SELECT
      sl.item_key,
      sl.item_name,
      sl.restaurant_key,
      sl.restaurant_name,
      sl.city_key,
      sl.city,
      sl.typical_price,
      sl.typical_calories,
      CASE
        WHEN sl.typical_price IS NULL OR sl.typical_price <= 0 OR sl.typical_calories IS NULL THEN NULL
        ELSE sl.typical_calories / sl.typical_price
      END AS calories_per_dollar,
      sl.score,
      sl.band,
      sl.sample_count
    FROM similar_live sl
    CROSS JOIN identity i
    WHERE sl.sample_count >= public.dish_search_min_samples()
      AND (
        (
          sl.typical_price IS NOT NULL
          AND i.typical_price IS NOT NULL
          AND sl.typical_price < i.typical_price
        )
        OR (
          sl.typical_price IS NOT NULL
          AND sl.typical_price > 0
          AND sl.typical_calories IS NOT NULL
          AND i.typical_price IS NOT NULL
          AND i.typical_price > 0
          AND i.typical_calories IS NOT NULL
          AND (sl.typical_calories / sl.typical_price) > (i.typical_calories / i.typical_price)
        )
      )
    ORDER BY
      CASE
        WHEN sl.typical_price IS NULL OR sl.typical_price <= 0 OR sl.typical_calories IS NULL THEN NULL
        ELSE sl.typical_calories / sl.typical_price
      END DESC NULLS LAST,
      sl.typical_price ASC NULLS LAST,
      sl.restaurant_key,
      sl.item_key
    LIMIT v_similar_limit
  ),
  similar_json AS (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'item_key', sr.item_key,
          'item_name', sr.item_name,
          'restaurant_key', sr.restaurant_key,
          'restaurant_name', sr.restaurant_name,
          'city_key', sr.city_key,
          'city', sr.city,
          'typical_price', sr.typical_price,
          'typical_calories', sr.typical_calories,
          'calories_per_dollar', sr.calories_per_dollar,
          'score', sr.score,
          'band', sr.band,
          'sample_count', sr.sample_count
        )
      ),
      '[]'::jsonb
    ) AS similar_dishes
    FROM similar_ranked sr
  )
  SELECT
    i.item_key,
    i.item_name,
    i.restaurant_key,
    i.restaurant_name,
    i.city_key,
    i.city,
    i.typical_price,
    i.typical_calories,
    i.price_min,
    i.price_max,
    i.calories_min,
    i.calories_max,
    CASE
      WHEN i.typical_price IS NULL OR i.typical_price <= 0 OR i.typical_calories IS NULL THEN NULL
      ELSE i.typical_calories / i.typical_price
    END AS calories_per_dollar,
    i.score,
    i.band,
    i.confidence,
    i.sample_count,
    rs.taste_avg,
    rs.quality_avg,
    rs.portion_avg,
    rs.would_order_again_pct,
    COALESCE(rs.rating_count, 0) AS rating_count,
    ph.price_history,
    bh.bitter_history,
    tr.tags,
    sj.similar_dishes
  FROM identity i
  CROSS JOIN rating_stats rs
  CROSS JOIN price_hist ph
  CROSS JOIN bitter_hist bh
  CROSS JOIN tag_rows tr
  CROSS JOIN similar_json sj
  WHERE CASE
    WHEN v_has_blocks THEN COALESCE(i.sample_count, 0) > 0
    ELSE i.score IS NOT NULL
      OR COALESCE(i.sample_count, 0) > 0
      OR EXISTS (SELECT 1 FROM stored)
      OR EXISTS (SELECT 1 FROM bitter)
  END;
END;
$$;


DELETE FROM public.item_bitter_score_weeks w
WHERE NOT EXISTS (
  SELECT 1 FROM public.item_bitter_scores s
  WHERE s.restaurant_key = w.restaurant_key
    AND s.city_key = w.city_key
    AND s.item_key = w.item_key
);

REVOKE ALL ON FUNCTION public.get_dish_detail(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_dish_detail(text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.snapshot_item_bitter_score_weeks(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.snapshot_item_bitter_score_weeks(text[]) TO service_role;
REVOKE ALL ON FUNCTION public.snapshot_item_bitter_week_row() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.snapshot_item_bitter_week_row() TO service_role;
REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;
