/*
  Nearby restaurants from rounded device coordinates.

  The client sends latitude and longitude already rounded to about 1 km
  (two decimal places). This function rounds again, never stores the
  query point, and never writes a diner location. Restaurant pins come
  from scored receipts. Hidden authors stay out of the pin. Blocks skip
  that diner's receipts for the viewer. Scores, bands, confidence, and
  Go/Avoid signals use the stored Discover aggregates, which already
  apply anti-gaming caps and hidden-author rules.

  Distance uses a bounding box on receipts.location_lat/lng, then
  haversine. No PostGIS or earthdistance extension is required.
*/

CREATE INDEX IF NOT EXISTS idx_receipts_scored_location
  ON public.receipts (location_lat, location_lng)
  WHERE total > 0
    AND location_lat IS NOT NULL
    AND location_lng IS NOT NULL
    AND restaurant_key <> '';

CREATE OR REPLACE FUNCTION public.nearby_round_coord(p_value numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_value IS NULL THEN NULL
    ELSE round(p_value, 2)
  END;
$$;

REVOKE ALL ON FUNCTION public.nearby_round_coord(numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nearby_round_coord(numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.nearby_haversine_km(
  p_lat1 numeric,
  p_lng1 numeric,
  p_lat2 numeric,
  p_lng2 numeric
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_lat1 IS NULL OR p_lng1 IS NULL OR p_lat2 IS NULL OR p_lng2 IS NULL THEN NULL
    ELSE (
      6371.0 * 2.0 * asin(
        sqrt(
          power(sin(radians((p_lat2 - p_lat1) / 2.0)), 2)
          + cos(radians(p_lat1)) * cos(radians(p_lat2))
            * power(sin(radians((p_lng2 - p_lng1) / 2.0)), 2)
        )
      )
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.nearby_haversine_km(numeric, numeric, numeric, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nearby_haversine_km(numeric, numeric, numeric, numeric)
  TO service_role;

CREATE OR REPLACE FUNCTION public.nearby_default_radius_km()
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 5::numeric;
$$;

REVOKE ALL ON FUNCTION public.nearby_default_radius_km() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nearby_default_radius_km() TO service_role;

CREATE OR REPLACE FUNCTION public.nearby_max_radius_km()
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 25::numeric;
$$;

REVOKE ALL ON FUNCTION public.nearby_max_radius_km() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.nearby_max_radius_km() TO service_role;

CREATE OR REPLACE FUNCTION public.list_nearby_restaurants(
  p_lat numeric,
  p_lng numeric,
  p_radius_km numeric DEFAULT 5,
  p_limit integer DEFAULT 50
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  restaurant_name text,
  city text,
  location_lat numeric,
  location_lng numeric,
  distance_km numeric,
  score numeric,
  band text,
  confidence text,
  sample_count integer,
  signal text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lat numeric;
  v_lng numeric;
  v_radius numeric;
  v_limit integer;
  v_lat_delta numeric;
  v_lng_delta numeric;
  v_blocked uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF p_lat IS NULL OR p_lng IS NULL
     OR p_lat < -90 OR p_lat > 90
     OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'invalid coordinates';
  END IF;

  v_lat := public.nearby_round_coord(p_lat);
  v_lng := public.nearby_round_coord(p_lng);
  v_radius := LEAST(
    GREATEST(COALESCE(p_radius_km, public.nearby_default_radius_km()), 0.5),
    public.nearby_max_radius_km()
  );
  v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 50);
  v_lat_delta := v_radius / 111.32;
  v_lng_delta := v_radius / GREATEST(111.32 * cos(radians(v_lat)), 0.01);
  v_blocked := public.viewer_blocked_ids();

  RETURN QUERY
  WITH boxed AS (
    SELECT
      r.restaurant_key,
      r.city_key,
      r.restaurant_name,
      COALESCE(r.location_city, '') AS location_city,
      r.location_lat,
      r.location_lng,
      r.calories_per_dollar
    FROM public.receipts r
    WHERE r.total > 0
      AND r.restaurant_key <> ''
      AND r.location_lat IS NOT NULL
      AND r.location_lng IS NOT NULL
      AND r.location_lat BETWEEN (v_lat - v_lat_delta) AND (v_lat + v_lat_delta)
      AND (
        (
          v_lng - v_lng_delta <= -180
          AND v_lng + v_lng_delta >= 180
        )
        OR (
          v_lng - v_lng_delta < -180
          AND (r.location_lng >= v_lng - v_lng_delta + 360 OR r.location_lng <= v_lng + v_lng_delta)
        )
        OR (
          v_lng + v_lng_delta > 180
          AND (r.location_lng >= v_lng - v_lng_delta OR r.location_lng <= v_lng + v_lng_delta - 360)
        )
        OR r.location_lng BETWEEN (v_lng - v_lng_delta) AND (v_lng + v_lng_delta)
      )
      AND NOT public.is_user_hidden(r.user_id)
      AND NOT (r.user_id = ANY (v_blocked))
  ),
  pins AS (
    SELECT DISTINCT ON (b.restaurant_key, b.city_key)
      b.restaurant_key,
      b.city_key,
      b.restaurant_name,
      b.location_city,
      b.location_lat,
      b.location_lng
    FROM boxed b
    ORDER BY
      b.restaurant_key,
      b.city_key,
      public.nearby_haversine_km(v_lat, v_lng, b.location_lat, b.location_lng) ASC,
      b.restaurant_name,
      b.location_lat,
      b.location_lng
  ),
  named AS (
    SELECT DISTINCT ON (b.restaurant_key, b.city_key)
      b.restaurant_key,
      b.city_key,
      b.restaurant_name,
      b.location_city
    FROM (
      SELECT
        boxed.restaurant_key,
        boxed.city_key,
        boxed.restaurant_name,
        boxed.location_city,
        COUNT(*) AS n
      FROM boxed
      GROUP BY boxed.restaurant_key, boxed.city_key, boxed.restaurant_name, boxed.location_city
    ) b
    ORDER BY b.restaurant_key, b.city_key, b.n DESC, b.restaurant_name
  ),
  scored AS (
    SELECT
      named.restaurant_key,
      named.city_key,
      COALESCE(NULLIF(scores.restaurant_name, ''), named.restaurant_name) AS restaurant_name,
      COALESCE(NULLIF(scores.city, ''), named.location_city) AS city,
      pins.location_lat,
      pins.location_lng,
      public.nearby_haversine_km(v_lat, v_lng, pins.location_lat, pins.location_lng) AS distance_km,
      scores.score,
      scores.band,
      scores.confidence,
      COALESCE(scores.sample_count, 0) AS sample_count
    FROM named
    JOIN pins
      ON pins.restaurant_key = named.restaurant_key
     AND pins.city_key = named.city_key
    LEFT JOIN public.restaurant_bitter_scores scores
      ON scores.restaurant_key = named.restaurant_key
     AND scores.city_key = named.city_key
  )
  SELECT
    s.restaurant_key,
    s.city_key,
    s.restaurant_name,
    s.city,
    s.location_lat,
    s.location_lng,
    round(s.distance_km, 2) AS distance_km,
    s.score,
    s.band,
    s.confidence,
    s.sample_count,
    CASE
      WHEN s.score IS NOT NULL
       AND s.score >= public.discover_go_now_min_score()
       AND s.sample_count >= public.discover_go_now_min_samples()
       AND s.confidence IN ('med', 'high') THEN 'go'
      WHEN s.band = 'bitter'
       AND s.sample_count >= public.discover_avoid_min_samples()
       AND s.confidence IN ('med', 'high') THEN 'avoid'
      ELSE NULL
    END AS signal
  FROM scored s
  WHERE s.distance_km IS NOT NULL
    AND s.distance_km <= v_radius
  ORDER BY s.distance_km ASC, s.restaurant_name ASC
  LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.list_nearby_restaurants(numeric, numeric, numeric, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_nearby_restaurants(numeric, numeric, numeric, integer)
  TO authenticated, service_role;
