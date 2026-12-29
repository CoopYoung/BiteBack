/*
  Weekly Bitter Scale history and Discover lists.

  restaurant_bitter_score_weeks stores one aggregate snapshot per
  restaurant, city, and UTC Monday. snapshot_bitter_score_weeks upserts
  the current restaurant_bitter_scores. It is service-role only.
  refresh_bitter_scores snapshots the affected cities after scores
  rebuild. Public reads are aggregates only. Clients cannot write.

  Discover lists and city search are SECURITY DEFINER reads that return
  restaurant aggregates. Hidden authors are already excluded from the
  stored Bitter Scale. Review counts skip hidden reviews and hidden
  authors. Blocks stay per-viewer on live rating summaries, matching
  the stored score tables.
*/

CREATE OR REPLACE FUNCTION public.bitter_utc_week_start(p_at timestamptz DEFAULT now())
RETURNS date
LANGUAGE sql
STABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT (date_trunc('week', p_at AT TIME ZONE 'UTC'))::date;
$$;

CREATE OR REPLACE FUNCTION public.discover_go_now_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 5; $$;

CREATE OR REPLACE FUNCTION public.discover_go_now_min_score()
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 60::numeric; $$;

CREATE OR REPLACE FUNCTION public.discover_hidden_gem_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 2; $$;

CREATE OR REPLACE FUNCTION public.discover_hidden_gem_max_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 7; $$;

CREATE OR REPLACE FUNCTION public.discover_hidden_gem_min_score()
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 60::numeric; $$;

CREATE OR REPLACE FUNCTION public.discover_hidden_gem_max_reviews()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 4; $$;

CREATE OR REPLACE FUNCTION public.discover_slipping_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 5; $$;

CREATE OR REPLACE FUNCTION public.discover_slipping_lookback_weeks()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 4; $$;

CREATE OR REPLACE FUNCTION public.discover_slipping_min_drop()
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 1::numeric; $$;

CREATE OR REPLACE FUNCTION public.discover_avoid_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 5; $$;

CREATE OR REPLACE FUNCTION public.discover_list_limit()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 20; $$;

REVOKE ALL ON FUNCTION public.bitter_utc_week_start(timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_go_now_min_samples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_go_now_min_score() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_hidden_gem_min_samples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_hidden_gem_max_samples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_hidden_gem_min_score() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_hidden_gem_max_reviews() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_slipping_min_samples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_slipping_lookback_weeks() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_slipping_min_drop() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_avoid_min_samples() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.discover_list_limit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bitter_utc_week_start(timestamptz) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_go_now_min_samples() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_go_now_min_score() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_hidden_gem_min_samples() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_hidden_gem_max_samples() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_hidden_gem_min_score() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_hidden_gem_max_reviews() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_slipping_min_samples() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_slipping_lookback_weeks() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_slipping_min_drop() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_avoid_min_samples() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.discover_list_limit() TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.restaurant_bitter_score_weeks (
  restaurant_key TEXT NOT NULL,
  city_key TEXT NOT NULL,
  week_start DATE NOT NULL,
  score NUMERIC NOT NULL,
  band TEXT NOT NULL CHECK (band IN ('sweet', 'solid', 'meh', 'bitter')),
  sample_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (restaurant_key, city_key, week_start)
);

CREATE INDEX IF NOT EXISTS restaurant_bitter_score_weeks_city_week_idx
  ON public.restaurant_bitter_score_weeks (city_key, week_start DESC);

CREATE INDEX IF NOT EXISTS restaurant_bitter_scores_city_name_idx
  ON public.restaurant_bitter_scores (city_key, restaurant_name);

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE INDEX IF NOT EXISTS restaurant_bitter_scores_name_trgm_idx
  ON public.restaurant_bitter_scores
  USING gin (restaurant_name extensions.gin_trgm_ops);

ALTER TABLE public.restaurant_bitter_score_weeks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read weekly bitter snapshots"
  ON public.restaurant_bitter_score_weeks FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE ALL ON TABLE public.restaurant_bitter_score_weeks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.restaurant_bitter_score_weeks TO anon, authenticated;
GRANT ALL ON TABLE public.restaurant_bitter_score_weeks TO service_role;

CREATE OR REPLACE FUNCTION public.snapshot_bitter_score_weeks(p_city_keys text[] DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  week date := public.bitter_utc_week_start(now());
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
  written integer := 0;
BEGIN
  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
    IF COALESCE(array_length(cities, 1), 0) = 0 THEN
      RETURN 0;
    END IF;
  END IF;

  INSERT INTO public.restaurant_bitter_score_weeks (
    restaurant_key,
    city_key,
    week_start,
    score,
    band,
    sample_count
  )
  SELECT
    s.restaurant_key,
    s.city_key,
    week,
    s.score,
    s.band,
    s.sample_count
  FROM public.restaurant_bitter_scores s
  WHERE NOT scoped OR s.city_key = ANY (cities)
  ON CONFLICT (restaurant_key, city_key, week_start)
  DO UPDATE SET
    score = EXCLUDED.score,
    band = EXCLUDED.band,
    sample_count = EXCLUDED.sample_count
  WHERE (restaurant_bitter_score_weeks.score,
         restaurant_bitter_score_weeks.band,
         restaurant_bitter_score_weeks.sample_count)
    IS DISTINCT FROM (EXCLUDED.score, EXCLUDED.band, EXCLUDED.sample_count);

  GET DIAGNOSTICS written = ROW_COUNT;

  -- Remove public history when no visible source data remains, for example
  -- after account deletion or when the only remaining author is hidden.
  DELETE FROM public.restaurant_bitter_score_weeks w
  WHERE (NOT scoped OR w.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1
      FROM public.restaurant_bitter_scores s
      WHERE s.restaurant_key = w.restaurant_key
        AND s.city_key = w.city_key
    );

  RETURN written;
END;
$$;

REVOKE ALL ON FUNCTION public.snapshot_bitter_score_weeks(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.snapshot_bitter_score_weeks(text[]) TO service_role;

ALTER FUNCTION public.refresh_bitter_scores(text[]) RENAME TO refresh_bitter_scores_compute;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores_compute(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores_compute(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.refresh_bitter_scores_compute(p_city_keys);
  PERFORM public.snapshot_bitter_score_weeks(p_city_keys);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.discover_review_count(p_restaurant_key text, p_city_key text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(*)::integer
  FROM public.restaurant_reviews r
  WHERE r.restaurant_key = p_restaurant_key
    AND r.city_key = p_city_key
    AND r.hidden_at IS NULL
    AND NOT public.is_user_hidden(r.user_id);
$$;

REVOKE ALL ON FUNCTION public.discover_review_count(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.discover_review_count(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.list_discover_cities()
RETURNS TABLE (
  city_key text,
  city text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    s.city_key,
    (
      SELECT x.city
      FROM public.restaurant_bitter_scores x
      WHERE x.city_key = s.city_key
      GROUP BY x.city
      ORDER BY COUNT(*) DESC, x.city
      LIMIT 1
    ) AS city
  FROM public.restaurant_bitter_scores s
  WHERE s.city_key <> ''
  GROUP BY s.city_key
  ORDER BY 2, 1;
$$;

REVOKE ALL ON FUNCTION public.list_discover_cities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_discover_cities() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_discover_restaurants(
  p_city text,
  p_list text,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  restaurant_name text,
  city text,
  score numeric,
  band text,
  confidence text,
  sample_count integer,
  review_count integer,
  score_delta numeric,
  sparkline numeric[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city text := public.city_key(p_city);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, public.discover_list_limit()), 1), 50);
  v_offset integer := LEAST(GREATEST(COALESCE(p_offset, 0), 0), 10000);
  v_week date := public.bitter_utc_week_start(now());
  v_lookback date := (v_week - (public.discover_slipping_lookback_weeks() * 7));
BEGIN
  IF p_list IS DISTINCT FROM 'go_now'
     AND p_list IS DISTINCT FROM 'hidden_gems'
     AND p_list IS DISTINCT FROM 'slipping'
     AND p_list IS DISTINCT FROM 'avoid' THEN
    RAISE EXCEPTION 'invalid discover list';
  END IF;

  RETURN QUERY
  WITH weeks AS (
    SELECT generate_series(0, 7) AS idx
  ),
  base AS (
    SELECT
      s.restaurant_key,
      s.city_key,
      s.restaurant_name,
      s.city,
      s.score,
      s.band,
      s.confidence,
      s.sample_count,
      public.discover_review_count(s.restaurant_key, s.city_key) AS review_count,
      past.score AS past_score,
      CASE
        WHEN past.score IS NULL THEN NULL
        ELSE past.score - s.score
      END AS score_delta,
      ARRAY(
        SELECT w.score
        FROM weeks
        LEFT JOIN public.restaurant_bitter_score_weeks w
          ON w.restaurant_key = s.restaurant_key
         AND w.city_key = s.city_key
         AND w.week_start = (v_week - ((7 - weeks.idx) * 7))
        ORDER BY weeks.idx
      ) AS sparkline
    FROM public.restaurant_bitter_scores s
    LEFT JOIN public.restaurant_bitter_score_weeks past
      ON past.restaurant_key = s.restaurant_key
     AND past.city_key = s.city_key
     AND past.week_start = v_lookback
    WHERE (v_city = '' OR s.city_key = v_city)
  )
  SELECT
    b.restaurant_key,
    b.city_key,
    b.restaurant_name,
    b.city,
    b.score,
    b.band,
    b.confidence,
    b.sample_count,
    b.review_count,
    b.score_delta,
    b.sparkline
  FROM base b
  WHERE
    CASE p_list
      WHEN 'go_now' THEN
        b.score >= public.discover_go_now_min_score()
        AND b.sample_count >= public.discover_go_now_min_samples()
        AND b.confidence IN ('med', 'high')
      WHEN 'hidden_gems' THEN
        b.score >= public.discover_hidden_gem_min_score()
        AND b.sample_count >= public.discover_hidden_gem_min_samples()
        AND (
          b.sample_count <= public.discover_hidden_gem_max_samples()
          AND b.review_count <= public.discover_hidden_gem_max_reviews()
        )
      WHEN 'slipping' THEN
        b.sample_count >= public.discover_slipping_min_samples()
        AND b.score_delta IS NOT NULL
        AND b.score_delta >= public.discover_slipping_min_drop()
      WHEN 'avoid' THEN
        b.band = 'bitter'
        AND b.sample_count >= public.discover_avoid_min_samples()
        AND b.confidence IN ('med', 'high')
      ELSE false
    END
  ORDER BY
    CASE WHEN p_list = 'slipping' THEN b.score_delta END DESC NULLS LAST,
    CASE WHEN p_list = 'avoid' THEN b.score END ASC NULLS LAST,
    CASE WHEN p_list IN ('go_now', 'hidden_gems') THEN b.score END DESC NULLS LAST,
    b.restaurant_name
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_discover_restaurants(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_discover_restaurants(text, text, integer, integer)
  TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.search_city_restaurants(
  p_city text,
  p_query text,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  restaurant_name text,
  city text,
  score numeric,
  band text,
  confidence text,
  sample_count integer,
  sparkline numeric[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city text := public.city_key(p_city);
  v_query text := left(trim(COALESCE(p_query, '')), 80);
  v_pattern text := '%' || replace(replace(replace(v_query, chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_') || '%';
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset integer := LEAST(GREATEST(COALESCE(p_offset, 0), 0), 10000);
  v_week date := public.bitter_utc_week_start(now());
BEGIN
  IF v_city = '' OR v_query = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH weeks AS (
    SELECT generate_series(0, 7) AS idx
  )
  SELECT
    s.restaurant_key,
    s.city_key,
    s.restaurant_name,
    s.city,
    s.score,
    s.band,
    s.confidence,
    s.sample_count,
    ARRAY(
      SELECT w.score
      FROM weeks
      LEFT JOIN public.restaurant_bitter_score_weeks w
        ON w.restaurant_key = s.restaurant_key
       AND w.city_key = s.city_key
       AND w.week_start = (v_week - ((7 - weeks.idx) * 7))
      ORDER BY weeks.idx
    ) AS sparkline
  FROM public.restaurant_bitter_scores s
  WHERE s.city_key = v_city
    AND s.restaurant_name ILIKE v_pattern
  ORDER BY s.restaurant_name, s.restaurant_key
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.search_city_restaurants(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_city_restaurants(text, text, integer, integer)
  TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_restaurant_bitter_weeks(
  p_restaurant text,
  p_city text DEFAULT ''
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  week_start date,
  score numeric,
  band text,
  sample_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    w.restaurant_key,
    w.city_key,
    w.week_start,
    w.score,
    w.band,
    w.sample_count
  FROM public.restaurant_bitter_score_weeks w
  WHERE w.restaurant_key = public.restaurant_key(p_restaurant)
    AND (
      public.city_key(p_city) = ''
      OR w.city_key = public.city_key(p_city)
    )
    AND w.week_start >= (public.bitter_utc_week_start(now()) - 49)
  ORDER BY w.week_start;
$$;

REVOKE ALL ON FUNCTION public.list_restaurant_bitter_weeks(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_restaurant_bitter_weeks(text, text)
  TO anon, authenticated, service_role;

SELECT public.snapshot_bitter_score_weeks();
