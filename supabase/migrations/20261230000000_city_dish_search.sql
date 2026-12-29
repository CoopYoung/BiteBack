/*
  Citywide dish search.

  city_dish_scores stores one public aggregate per city, restaurant, and
  normalized item name. Hidden authors are excluded. Typical price and
  calories are medians of scored line items. last_seen_at is the newest
  contributing receipt. Vegetarian tag tallies are copied so a diet
  filter can use existing crowd labels. Clients cannot write the table.

  refresh_city_dish_scores rebuilds only the requested cities, or every
  city when the argument is null. It runs after refresh_bitter_scores so
  receipt, line-item, rating, and hidden-author triggers stay city-scoped.
  Tag tally changes update vegetarian counts on the matching dish rows.

  search_city_dishes is a SECURITY DEFINER read. It matches item_key
  case-insensitively, pages with a stable keyset, and returns aggregates
  only. Blocked authors are removed for the signed-in viewer. Query
  length and page size are bounded. EXECUTE is granted to authenticated,
  not anon.
*/

CREATE OR REPLACE FUNCTION public.dish_search_query_max()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 80; $$;

CREATE OR REPLACE FUNCTION public.dish_search_page_max()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 50; $$;

CREATE OR REPLACE FUNCTION public.dish_search_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 2; $$;

CREATE OR REPLACE FUNCTION public.dish_search_rank_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 5; $$;

REVOKE ALL ON FUNCTION public.dish_search_query_max() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dish_search_page_max() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dish_search_min_samples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dish_search_rank_min_samples() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dish_search_query_max() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dish_search_page_max() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dish_search_min_samples() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.dish_search_rank_min_samples() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.city_dish_scores (
  city_key TEXT NOT NULL,
  restaurant_key TEXT NOT NULL,
  item_key TEXT NOT NULL,
  item_name TEXT NOT NULL DEFAULT '',
  restaurant_name TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  typical_price NUMERIC,
  typical_calories INTEGER,
  calories_per_dollar NUMERIC,
  score NUMERIC NOT NULL,
  band TEXT NOT NULL CHECK (band IN ('sweet', 'solid', 'meh', 'bitter')),
  confidence TEXT NOT NULL CHECK (confidence IN ('low', 'med', 'high')),
  sample_count INTEGER NOT NULL DEFAULT 0,
  last_seen_at TIMESTAMPTZ,
  vegetarian_up INTEGER NOT NULL DEFAULT 0,
  vegetarian_down INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (city_key, restaurant_key, item_key)
);

CREATE INDEX IF NOT EXISTS city_dish_scores_city_item_idx
  ON public.city_dish_scores (city_key, item_key);

CREATE INDEX IF NOT EXISTS city_dish_scores_item_trgm_idx
  ON public.city_dish_scores
  USING gin (item_key extensions.gin_trgm_ops);

CREATE INDEX IF NOT EXISTS city_dish_scores_city_score_idx
  ON public.city_dish_scores (city_key, score DESC, restaurant_key, item_key);

CREATE INDEX IF NOT EXISTS city_dish_scores_city_price_idx
  ON public.city_dish_scores (city_key, typical_price, restaurant_key, item_key);

CREATE INDEX IF NOT EXISTS city_dish_scores_city_value_idx
  ON public.city_dish_scores (city_key, calories_per_dollar DESC, restaurant_key, item_key);

CREATE INDEX IF NOT EXISTS city_dish_scores_city_seen_idx
  ON public.city_dish_scores (city_key, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_receipts_city_scored
  ON public.receipts (city_key)
  WHERE total > 0;

ALTER TABLE public.city_dish_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Signed-in diners can read city dish scores"
  ON public.city_dish_scores FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE public.city_dish_scores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.city_dish_scores TO authenticated;
GRANT ALL ON TABLE public.city_dish_scores TO service_role;

CREATE OR REPLACE FUNCTION public.city_dish_median(p_values numeric[])
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_values IS NULL OR COALESCE(array_length(p_values, 1), 0) = 0 THEN NULL
    WHEN array_length(p_values, 1) % 2 = 1 THEN
      (SELECT v FROM unnest(p_values) AS v ORDER BY v OFFSET (array_length(p_values, 1) / 2) LIMIT 1)
    ELSE (
      SELECT AVG(v)
      FROM (
        SELECT v
        FROM unnest(p_values) AS v
        ORDER BY v
        OFFSET (array_length(p_values, 1) / 2 - 1)
        LIMIT 2
      ) mid
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.city_dish_median(numeric[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.city_dish_median(numeric[]) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_city_dish_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
BEGIN
  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
    IF COALESCE(array_length(cities, 1), 0) = 0 THEN
      RETURN;
    END IF;
  END IF;

  DELETE FROM public.city_dish_scores
  WHERE NOT scoped OR city_key = ANY (cities);

  INSERT INTO public.city_dish_scores (
    city_key,
    restaurant_key,
    item_key,
    item_name,
    restaurant_name,
    city,
    typical_price,
    typical_calories,
    calories_per_dollar,
    score,
    band,
    confidence,
    sample_count,
    last_seen_at,
    vegetarian_up,
    vegetarian_down,
    updated_at
  )
  WITH visible AS (
    SELECT
      COALESCE(r.city_key, '') AS city_key,
      COALESCE(r.restaurant_key, '') AS restaurant_key,
      public.item_key(li.item_name) AS item_key,
      li.item_name,
      r.restaurant_name,
      COALESCE(r.location_city, '') AS city,
      li.price,
      li.calories,
      COALESCE(r.receipt_date::timestamp AT TIME ZONE 'UTC', r.created_at) AS seen_at
    FROM public.line_items li
    JOIN public.receipts r ON r.id = li.receipt_id
    WHERE r.total > 0
      AND NOT public.is_user_hidden(r.user_id)
      AND public.item_key(li.item_name) <> ''
      AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
  ),
  item_names AS (
    SELECT city_key, restaurant_key, item_key, item_name
    FROM (
      SELECT
        city_key,
        restaurant_key,
        item_key,
        item_name,
        ROW_NUMBER() OVER (
          PARTITION BY city_key, restaurant_key, item_key
          ORDER BY COUNT(*) DESC, item_name
        ) AS rn
      FROM visible
      GROUP BY city_key, restaurant_key, item_key, item_name
    ) ranked
    WHERE rn = 1
  ),
  restaurant_names AS (
    SELECT city_key, restaurant_key, restaurant_name
    FROM (
      SELECT
        city_key,
        restaurant_key,
        restaurant_name,
        ROW_NUMBER() OVER (
          PARTITION BY city_key, restaurant_key
          ORDER BY COUNT(*) DESC, restaurant_name
        ) AS rn
      FROM visible
      GROUP BY city_key, restaurant_key, restaurant_name
    ) ranked
    WHERE rn = 1
  ),
  city_names AS (
    SELECT city_key, city
    FROM (
      SELECT
        city_key,
        city,
        ROW_NUMBER() OVER (
          PARTITION BY city_key
          ORDER BY COUNT(*) DESC, city
        ) AS rn
      FROM visible
      GROUP BY city_key, city
    ) ranked
    WHERE rn = 1
  ),
  grouped AS (
    SELECT
      v.city_key,
      v.restaurant_key,
      v.item_key,
      public.city_dish_median(ARRAY_AGG(v.price) FILTER (WHERE v.price IS NOT NULL AND v.price > 0)) AS typical_price,
      public.city_dish_median(ARRAY_AGG(v.calories::numeric) FILTER (WHERE v.calories IS NOT NULL AND v.calories >= 0)) AS typical_calories,
      COUNT(*)::integer AS sample_count,
      MAX(v.seen_at) AS last_seen_at
    FROM visible v
    GROUP BY v.city_key, v.restaurant_key, v.item_key
  )
  SELECT
    grouped.city_key,
    grouped.restaurant_key,
    grouped.item_key,
    COALESCE(item_names.item_name, grouped.item_key),
    COALESCE(restaurant_names.restaurant_name, grouped.restaurant_key),
    COALESCE(city_names.city, grouped.city_key),
    grouped.typical_price,
    CASE
      WHEN grouped.typical_calories IS NULL THEN NULL
      ELSE ROUND(grouped.typical_calories)::integer
    END,
    CASE
      WHEN grouped.typical_price IS NULL OR grouped.typical_price <= 0 OR grouped.typical_calories IS NULL
        THEN NULL
      ELSE grouped.typical_calories / grouped.typical_price
    END,
    COALESCE(ibs.score, 50),
    COALESCE(ibs.band, public.bitter_band(COALESCE(ibs.score, 50))),
    COALESCE(ibs.confidence, public.bitter_confidence(grouped.sample_count)),
    grouped.sample_count,
    grouped.last_seen_at,
    COALESCE(tags.up_votes, 0),
    COALESCE(tags.down_votes, 0),
    now()
  FROM grouped
  LEFT JOIN item_names
    ON item_names.city_key = grouped.city_key
   AND item_names.restaurant_key = grouped.restaurant_key
   AND item_names.item_key = grouped.item_key
  LEFT JOIN restaurant_names
    ON restaurant_names.city_key = grouped.city_key
   AND restaurant_names.restaurant_key = grouped.restaurant_key
  LEFT JOIN city_names
    ON city_names.city_key = grouped.city_key
  LEFT JOIN public.item_bitter_scores ibs
    ON ibs.city_key = grouped.city_key
   AND ibs.restaurant_key = grouped.restaurant_key
   AND ibs.item_key = grouped.item_key
  LEFT JOIN public.item_tag_tallies tags
    ON tags.restaurant_name = grouped.restaurant_key
   AND tags.tag = 'vegetarian'
   AND (
     tags.item_name = grouped.item_key
     OR public.item_key(tags.item_name) = grouped.item_key
   );
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_city_dish_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_city_dish_scores(text[]) TO service_role;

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

REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_city_dish_vegetarian_tags()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item text := public.item_key(COALESCE(NEW.item_name, OLD.item_name));
  restaurant text := COALESCE(NEW.restaurant_name, OLD.restaurant_name);
  tag text := COALESCE(NEW.tag, OLD.tag);
BEGIN
  IF tag IS DISTINCT FROM 'vegetarian' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  UPDATE public.city_dish_scores d
  SET
    vegetarian_up = COALESCE((
      SELECT t.up_votes
      FROM public.item_tag_tallies t
      WHERE t.restaurant_name = restaurant
        AND t.tag = 'vegetarian'
        AND (t.item_name = d.item_key OR public.item_key(t.item_name) = d.item_key)
      LIMIT 1
    ), 0),
    vegetarian_down = COALESCE((
      SELECT t.down_votes
      FROM public.item_tag_tallies t
      WHERE t.restaurant_name = restaurant
        AND t.tag = 'vegetarian'
        AND (t.item_name = d.item_key OR public.item_key(t.item_name) = d.item_key)
      LIMIT 1
    ), 0),
    updated_at = now()
  WHERE d.restaurant_key = restaurant
    AND d.item_key = item;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_city_dish_vegetarian_tags() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_city_dish_vegetarian_tags ON public.item_tag_tallies;
CREATE TRIGGER sync_city_dish_vegetarian_tags
  AFTER INSERT OR UPDATE OR DELETE ON public.item_tag_tallies
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_city_dish_vegetarian_tags();

CREATE OR REPLACE FUNCTION public.viewer_blocked_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(array_agg(b.blocked_id), ARRAY[]::uuid[])
  FROM public.user_blocks b
  WHERE b.blocker_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.viewer_blocked_ids() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viewer_blocked_ids() TO service_role;

CREATE OR REPLACE FUNCTION public.viewer_wants_vegetarian_dishes()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT
        COALESCE((u.dietary_preferences ->> 'vegetarian')::boolean, false)
        OR COALESCE((u.dietary_preferences ->> 'vegan')::boolean, false)
      FROM public.users u
      WHERE u.id = auth.uid()
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.viewer_wants_vegetarian_dishes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.viewer_wants_vegetarian_dishes() TO service_role;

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
      CASE v_sort
        WHEN 'price' THEN COALESCE(live.typical_price, 'Infinity'::numeric)
        WHEN 'value' THEN COALESCE(
          CASE
            WHEN live.typical_price IS NULL OR live.typical_price <= 0 OR live.typical_calories IS NULL THEN NULL
            ELSE live.typical_calories / live.typical_price
          END,
          '-Infinity'::numeric
        )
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
        (v_sort = 'price' AND ranked.sort_value > p_cursor_sort)
        OR (v_sort <> 'price' AND ranked.sort_value < p_cursor_sort)
        OR (
          ranked.sort_value = p_cursor_sort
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

SELECT public.refresh_city_dish_scores();
