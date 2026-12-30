/*
  Receipt pins are rounded by the server to two decimal places (about 1 km).
  A restaurant coordinate is returned only when at least three distinct,
  visible diners saved pins for that restaurant and city in the same
  rounded grid cell. Each diner's own receipt remains private.
*/

CREATE OR REPLACE FUNCTION public.round_receipt_coordinates()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.location_lat IS NULL OR NEW.location_lng IS NULL
     OR NOT (NEW.location_lat BETWEEN -90 AND 90)
     OR NOT (NEW.location_lng BETWEEN -180 AND 180) THEN
    NEW.location_lat := NULL;
    NEW.location_lng := NULL;
  ELSE
    NEW.location_lat := round(NEW.location_lat, 2);
    NEW.location_lng := round(NEW.location_lng, 2);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.round_receipt_coordinates() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.round_receipt_coordinates() TO service_role;

DROP TRIGGER IF EXISTS round_receipt_coordinates ON public.receipts;
CREATE TRIGGER round_receipt_coordinates
  BEFORE INSERT OR UPDATE ON public.receipts
  FOR EACH ROW EXECUTE FUNCTION public.round_receipt_coordinates();

-- Remove coordinates stored before server-side rounding was enforced.
UPDATE public.receipts
SET location_lat = CASE
      WHEN location_lat BETWEEN -90 AND 90 AND location_lng BETWEEN -180 AND 180
      THEN round(location_lat, 2) ELSE NULL END,
    location_lng = CASE
      WHEN location_lat BETWEEN -90 AND 90 AND location_lng BETWEEN -180 AND 180
      THEN round(location_lng, 2) ELSE NULL END
WHERE (location_lat IS NOT NULL OR location_lng IS NOT NULL)
  AND (
    location_lat IS NULL OR location_lng IS NULL
    OR NOT (location_lat BETWEEN -90 AND 90)
    OR NOT (location_lng BETWEEN -180 AND 180)
    OR location_lat <> round(location_lat, 2)
    OR location_lng <> round(location_lng, 2)
  );

ALTER TABLE public.receipts
  ADD CONSTRAINT receipts_coordinates_rounded CHECK (
    (location_lat IS NULL AND location_lng IS NULL)
    OR (
      location_lat IS NOT NULL AND location_lng IS NOT NULL
      AND location_lat BETWEEN -90 AND 90
      AND location_lng BETWEEN -180 AND 180
      AND location_lat = round(location_lat, 2)
      AND location_lng = round(location_lng, 2)
    )
  );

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
  WITH support_rows AS MATERIALIZED (
    SELECT
      r.restaurant_key,
      r.city_key,
      r.restaurant_name,
      COALESCE(r.location_city, '') AS location_city,
      round(r.location_lat, 2) AS location_lat,
      round(r.location_lng, 2) AS location_lng,
      r.user_id
    FROM public.receipts r
    WHERE r.total > 0
      AND r.restaurant_key <> ''
      AND r.location_lat IS NOT NULL
      AND r.location_lng IS NOT NULL
      AND r.location_lat BETWEEN (v_lat - v_lat_delta - 0.02) AND (v_lat + v_lat_delta + 0.02)
      AND (
        (
          v_lng - v_lng_delta - 0.02 <= -180
          AND v_lng + v_lng_delta + 0.02 >= 180
        )
        OR (
          v_lng - v_lng_delta - 0.02 < -180
          AND (r.location_lng >= v_lng - v_lng_delta - 0.02 + 360 OR r.location_lng <= v_lng + v_lng_delta + 0.02)
        )
        OR (
          v_lng + v_lng_delta + 0.02 > 180
          AND (r.location_lng >= v_lng - v_lng_delta - 0.02 OR r.location_lng <= v_lng + v_lng_delta + 0.02 - 360)
        )
        OR r.location_lng BETWEEN (v_lng - v_lng_delta - 0.02) AND (v_lng + v_lng_delta + 0.02)
      )
      AND NOT public.is_user_hidden(r.user_id)
      AND NOT (r.user_id = ANY (v_blocked))
  ),
  diner_cells AS MATERIALIZED (
    SELECT DISTINCT
      s.restaurant_key,
      s.city_key,
      round(s.location_lat, 2) AS location_lat,
      round(s.location_lng, 2) AS location_lng,
      s.user_id
    FROM support_rows s
    WHERE s.location_lat BETWEEN -90 AND 90
      AND s.location_lng BETWEEN -180 AND 180
  ),
  ranked AS (
    SELECT d.*,
           COUNT(*) OVER (
             PARTITION BY d.restaurant_key, d.city_key, d.location_lat, d.location_lng
           ) AS diners
    FROM diner_cells d
  ),
  supported AS MATERIALIZED (
    SELECT k.restaurant_key, k.city_key, k.location_lat, k.location_lng,
           MAX(k.diners) AS diners
    FROM ranked k
    WHERE k.diners >= 3
    GROUP BY k.restaurant_key, k.city_key, k.location_lat, k.location_lng
  ),
  pins AS MATERIALIZED (
    SELECT DISTINCT ON (b.restaurant_key, b.city_key)
      b.restaurant_key,
      b.city_key,
      b.location_lat,
      b.location_lng
    FROM supported b
    ORDER BY
      b.restaurant_key,
      b.city_key,
      public.nearby_haversine_km(v_lat, v_lng, b.location_lat, b.location_lng) ASC,
      b.location_lat,
      b.location_lng
  ),
  numbered AS (
    SELECT
      x.restaurant_key,
      x.city_key,
      x.restaurant_name,
      x.location_city,
      x.location_lat,
      x.location_lng,
      ROW_NUMBER() OVER (
        PARTITION BY x.restaurant_key, x.city_key, x.location_lat, x.location_lng, x.user_id
      ) AS diner_receipt
    FROM support_rows x
  ),
  boxed AS (
    SELECT y.*
    FROM (
      SELECT z.*,
             SUM(CASE WHEN z.diner_receipt = 1 THEN 1 ELSE 0 END) OVER (
               PARTITION BY z.restaurant_key, z.city_key, z.location_lat, z.location_lng
             ) AS diners
      FROM numbered z
    ) y
    WHERE y.diners >= 3
      AND public.nearby_haversine_km(v_lat, v_lng, y.location_lat, y.location_lng) <= v_radius
  ),
  named AS MATERIALIZED (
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

CREATE OR REPLACE FUNCTION public.list_restaurant_spots(
  p_city text DEFAULT '',
  p_limit integer DEFAULT NULL,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  restaurant_name text,
  location_city text,
  location_lat numeric,
  location_lng numeric,
  best_score numeric,
  scan_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
SET enable_nestloop = off
AS $$
  WITH scored AS (
    SELECT
      r.restaurant_name,
      COALESCE(r.location_city, '') AS location_city,
      r.restaurant_key,
      r.city_key,
      r.location_lat,
      r.location_lng,
      r.calories_per_dollar,
      r.user_id
    FROM public.receipts r
    WHERE r.total > 0
      AND r.restaurant_key <> ''
      AND (
        public.city_key(p_city) = ''
        OR r.city_key = public.city_key(p_city)
      )
  ),
  grouped AS (
    SELECT
      s.restaurant_key,
      s.city_key,
      MAX(s.calories_per_dollar) AS best_score,
      COUNT(*)::bigint AS scan_count
    FROM scored s
    GROUP BY s.restaurant_key, s.city_key
  ),
  names AS (
    SELECT DISTINCT ON (restaurant_key, city_key)
      restaurant_key,
      city_key,
      restaurant_name
    FROM (
      SELECT restaurant_key, city_key, restaurant_name, COUNT(*) AS n
      FROM scored
      GROUP BY restaurant_key, city_key, restaurant_name
    ) counted
    ORDER BY restaurant_key, city_key, n DESC, restaurant_name
  ),
  cities AS (
    SELECT DISTINCT ON (restaurant_key, city_key)
      restaurant_key,
      city_key,
      location_city
    FROM (
      SELECT restaurant_key, city_key, location_city, COUNT(*) AS n
      FROM scored
      GROUP BY restaurant_key, city_key, location_city
    ) counted
    ORDER BY restaurant_key, city_key, n DESC, location_city
  ),
  excluded_users AS MATERIALIZED (
    SELECT u.id
    FROM public.users u
    WHERE u.hidden_at IS NOT NULL
    UNION
    SELECT unnest(public.viewer_blocked_ids())
  ),
  pin_rows AS (
    SELECT
      r.restaurant_key,
      r.city_key,
      round(r.location_lat, 2) AS location_lat,
      round(r.location_lng, 2) AS location_lng,
      r.user_id
    FROM scored r
    WHERE (SELECT auth.uid()) IS NOT NULL
      AND r.location_lat IS NOT NULL
      AND r.location_lng IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM excluded_users e WHERE e.id = r.user_id
      )
  ),
  diner_cells AS MATERIALIZED (
    SELECT DISTINCT
      s.restaurant_key,
      s.city_key,
      round(s.location_lat, 2) AS location_lat,
      round(s.location_lng, 2) AS location_lng,
      s.user_id
    FROM pin_rows s
    WHERE s.location_lat BETWEEN -90 AND 90
      AND s.location_lng BETWEEN -180 AND 180
  ),
  ranked AS (
    SELECT d.*,
           COUNT(*) OVER (
             PARTITION BY d.restaurant_key, d.city_key, d.location_lat, d.location_lng
           ) AS diners
    FROM diner_cells d
  ),
  supported AS MATERIALIZED (
    SELECT k.restaurant_key, k.city_key, k.location_lat, k.location_lng,
           MAX(k.diners) AS diners
    FROM ranked k
    WHERE k.diners >= 3
    GROUP BY k.restaurant_key, k.city_key, k.location_lat, k.location_lng
  ),
  pins AS MATERIALIZED (
    SELECT DISTINCT ON (p.restaurant_key, p.city_key)
      p.restaurant_key,
      p.city_key,
      p.location_lat,
      p.location_lng
    FROM supported p
    ORDER BY p.restaurant_key, p.city_key, p.diners DESC,
             p.location_lat, p.location_lng
  )
  SELECT
    names.restaurant_name,
    cities.location_city,
    pins.location_lat,
    pins.location_lng,
    g.best_score,
    g.scan_count
  FROM grouped g
  JOIN names
    ON names.restaurant_key = g.restaurant_key
   AND names.city_key = g.city_key
  JOIN cities
    ON cities.restaurant_key = g.restaurant_key
   AND cities.city_key = g.city_key
  LEFT JOIN pins
    ON pins.restaurant_key = g.restaurant_key
   AND pins.city_key = g.city_key
  ORDER BY g.best_score DESC NULLS LAST, names.restaurant_name
  LIMIT CASE
    WHEN p_limit IS NULL THEN NULL
    ELSE GREATEST(1, LEAST(p_limit, 1000))
  END
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
$$;

-- Anonymous callers retain the city restaurant list, but receive no coordinates.
REVOKE ALL ON FUNCTION public.list_restaurant_spots(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_restaurant_spots(text, integer, integer)
  TO anon, authenticated, service_role;
