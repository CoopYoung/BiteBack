/*
  Country on profiles and receipts, plus scoped diner and restaurant boards.

  users.country is a nullable ISO 3166-1 alpha-2 code. It is public-safe,
  the same way city already is. receipts.country is copied at save time
  from a valid receipt country (location) or from the diner's country.
  Existing rows stay null.

  list_scoped_diner_leaderboard and list_scoped_restaurant_leaderboard
  page Global / Country / City boards. Weekly diner rank uses the UTC
  Monday week_start. All-time diner rank uses best_value_score. Restaurant
  boards rank restaurant_bitter_scores (all-time) or the current UTC week
  snapshot, and keep only med/high confidence rows at or above
  restaurant_leaderboard_min_samples(). Hidden diners stay off both
  boards. The diner board also drops users the viewer blocked. Each diner
  page repeats viewer_rank so the caller can show their place off-page.

  Read RPCs are SECURITY DEFINER with search_path = public, pg_temp and
  return public-safe fields only. Write helpers stay service-role.
*/

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS country TEXT;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_country_format;
ALTER TABLE public.users
  ADD CONSTRAINT users_country_format
  CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS country TEXT;

ALTER TABLE public.receipts
  DROP CONSTRAINT IF EXISTS receipts_country_format;
ALTER TABLE public.receipts
  ADD CONSTRAINT receipts_country_format
  CHECK (country IS NULL OR country ~ '^[A-Z]{2}$');

CREATE OR REPLACE FUNCTION public.normalize_country_code(p_country TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_country IS NULL OR btrim(p_country) = '' THEN NULL
    WHEN upper(btrim(p_country)) ~ '^[A-Z]{2}$' THEN upper(btrim(p_country))
    ELSE NULL
  END;
$$;

CREATE OR REPLACE FUNCTION public.restaurant_leaderboard_min_samples()
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 5;
$$;

CREATE OR REPLACE FUNCTION public.normalize_user_country()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.country IS NULL OR btrim(NEW.country) = '' THEN
    NEW.country := NULL;
    RETURN NEW;
  END IF;
  NEW.country := upper(btrim(NEW.country));
  IF NEW.country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'invalid country';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_user_country ON public.users;
CREATE TRIGGER normalize_user_country
  BEFORE INSERT OR UPDATE OF country ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_user_country();

CREATE OR REPLACE FUNCTION public.set_receipt_country()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  provided TEXT;
  owner_country TEXT;
BEGIN
  provided := public.normalize_country_code(NEW.country);
  IF provided IS NOT NULL THEN
    NEW.country := provided;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.country IS NOT NULL THEN
    NEW.country := OLD.country;
    RETURN NEW;
  END IF;

  SELECT public.normalize_country_code(u.country)
  INTO owner_country
  FROM public.users u
  WHERE u.id = NEW.user_id;

  NEW.country := owner_country;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_receipt_country ON public.receipts;
CREATE TRIGGER set_receipt_country
  BEFORE INSERT OR UPDATE OF country, user_id, location_city ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_receipt_country();

GRANT SELECT (country) ON TABLE public.users TO anon, authenticated;
GRANT INSERT (country) ON TABLE public.users TO authenticated;
GRANT UPDATE (country) ON TABLE public.users TO authenticated;

CREATE INDEX IF NOT EXISTS users_country_score_idx
  ON public.users (country, best_value_score DESC, id)
  WHERE total_scans > 0 AND country IS NOT NULL;

CREATE INDEX IF NOT EXISTS users_city_score_idx
  ON public.users (city, best_value_score DESC, id)
  WHERE total_scans > 0;

CREATE INDEX IF NOT EXISTS receipts_country_scored_created_idx
  ON public.receipts (country, created_at, user_id)
  WHERE total > 0;

CREATE INDEX IF NOT EXISTS receipts_restaurant_city_country_idx
  ON public.receipts (restaurant_key, city_key, country)
  WHERE total > 0;

CREATE INDEX IF NOT EXISTS restaurant_bitter_scores_score_idx
  ON public.restaurant_bitter_scores (score DESC, restaurant_key, city_key);

CREATE INDEX IF NOT EXISTS restaurant_bitter_score_weeks_week_score_idx
  ON public.restaurant_bitter_score_weeks (week_start, score DESC, restaurant_key, city_key);

CREATE OR REPLACE FUNCTION public.list_scoped_diner_leaderboard(
  p_period TEXT,
  p_scope TEXT,
  p_limit INT,
  p_offset INT,
  p_country TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL
)
RETURNS TABLE (
  rank BIGINT,
  user_id UUID,
  display_name TEXT,
  city TEXT,
  country TEXT,
  best_score NUMERIC,
  total_scans INT,
  viewer_rank BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset INT := LEAST(GREATEST(COALESCE(p_offset, 0), 0), 10000);
  v_scope TEXT := lower(btrim(COALESCE(p_scope, 'global')));
  v_period TEXT := lower(btrim(COALESCE(p_period, 'alltime')));
  v_country TEXT;
  v_city TEXT;
  v_viewer UUID := auth.uid();
  v_viewer_rank BIGINT;
  v_week TIMESTAMPTZ := (public.bitter_utc_week_start()::timestamp AT TIME ZONE 'UTC');
BEGIN
  IF v_period IS DISTINCT FROM 'weekly' AND v_period IS DISTINCT FROM 'alltime' THEN
    RAISE EXCEPTION 'invalid period';
  END IF;
  IF v_scope IS DISTINCT FROM 'global' AND v_scope IS DISTINCT FROM 'country' AND v_scope IS DISTINCT FROM 'city' THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;

  IF v_viewer IS NOT NULL THEN
    SELECT public.normalize_country_code(u.country), NULLIF(btrim(u.city), '')
    INTO v_country, v_city
    FROM public.users u
    WHERE u.id = v_viewer;
  END IF;
  v_country := COALESCE(public.normalize_country_code(p_country), v_country);
  v_city := COALESCE(NULLIF(btrim(COALESCE(p_city, '')), ''), v_city);

  IF v_scope = 'country' AND v_country IS NULL THEN
    RETURN;
  END IF;
  IF v_scope = 'city' AND v_city IS NULL THEN
    RETURN;
  END IF;

  IF v_period = 'weekly' THEN
    SELECT ranked.place
    INTO v_viewer_rank
    FROM (
      SELECT
        ROW_NUMBER() OVER (ORDER BY stats.person_score DESC, stats.person_id) AS place,
        stats.person_id
      FROM (
        SELECT
          u.id AS person_id,
          MAX(r.calories_per_dollar) AS person_score
        FROM receipts r
        JOIN users u ON u.id = r.user_id
        WHERE r.total > 0
          AND r.created_at >= v_week
          AND NOT public.is_user_hidden(u.id)
          AND (
            v_viewer IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM public.user_blocks b
              WHERE b.blocker_id = v_viewer AND b.blocked_id = u.id
            )
          )
          AND (
            v_scope = 'global'
            OR (v_scope = 'country' AND u.country = v_country)
            OR (v_scope = 'city' AND u.city = v_city)
          )
        GROUP BY u.id
      ) stats
    ) ranked
    WHERE ranked.person_id = v_viewer;

    RETURN QUERY
    SELECT
      page.place,
      page.person_id,
      page.person_name,
      page.person_city,
      page.person_country,
      page.person_score,
      page.person_scans,
      v_viewer_rank
    FROM (
      SELECT
        ranked.place,
        ranked.person_id,
        ranked.person_name,
        ranked.person_city,
        ranked.person_country,
        ranked.person_score,
        ranked.person_scans
      FROM (
        SELECT
          ROW_NUMBER() OVER (ORDER BY stats.person_score DESC, stats.person_id) AS place,
          stats.person_id,
          stats.person_name,
          stats.person_city,
          stats.person_country,
          stats.person_score,
          stats.person_scans
        FROM (
          SELECT
            u.id AS person_id,
            COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS person_name,
            u.city AS person_city,
            u.country AS person_country,
            MAX(r.calories_per_dollar) AS person_score,
            COUNT(*)::INT AS person_scans
          FROM receipts r
          JOIN users u ON u.id = r.user_id
          WHERE r.total > 0
            AND r.created_at >= v_week
            AND NOT public.is_user_hidden(u.id)
            AND (
              v_viewer IS NULL
              OR NOT EXISTS (
                SELECT 1 FROM public.user_blocks b
                WHERE b.blocker_id = v_viewer AND b.blocked_id = u.id
              )
            )
            AND (
              v_scope = 'global'
              OR (v_scope = 'country' AND u.country = v_country)
              OR (v_scope = 'city' AND u.city = v_city)
            )
          GROUP BY u.id, u.display_name, u.username, u.city, u.country
        ) stats
      ) ranked
      ORDER BY ranked.place
      LIMIT v_limit
      OFFSET v_offset
    ) page;

    IF NOT FOUND AND v_viewer_rank IS NOT NULL THEN
      RETURN QUERY
      SELECT
        NULL::BIGINT,
        NULL::UUID,
        NULL::TEXT,
        NULL::TEXT,
        NULL::TEXT,
        NULL::NUMERIC,
        NULL::INT,
        v_viewer_rank;
    END IF;
    RETURN;
  END IF;

  SELECT ranked.place
  INTO v_viewer_rank
  FROM (
    SELECT
      ROW_NUMBER() OVER (ORDER BY u.best_value_score DESC, u.id) AS place,
      u.id AS person_id
    FROM users u
    WHERE u.total_scans > 0
      AND NOT public.is_user_hidden(u.id)
      AND (
        v_viewer IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.user_blocks b
          WHERE b.blocker_id = v_viewer AND b.blocked_id = u.id
        )
      )
      AND (
        v_scope = 'global'
        OR (v_scope = 'country' AND u.country = v_country)
        OR (v_scope = 'city' AND u.city = v_city)
      )
  ) ranked
  WHERE ranked.person_id = v_viewer;

  RETURN QUERY
  SELECT
    page.place,
    page.person_id,
    page.person_name,
    page.person_city,
    page.person_country,
    page.person_score,
    page.person_scans,
    v_viewer_rank
  FROM (
    SELECT
      ranked.place,
      ranked.person_id,
      ranked.person_name,
      ranked.person_city,
      ranked.person_country,
      ranked.person_score,
      ranked.person_scans
    FROM (
      SELECT
        ROW_NUMBER() OVER (ORDER BY u.best_value_score DESC, u.id) AS place,
        u.id AS person_id,
        COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS person_name,
        u.city AS person_city,
        u.country AS person_country,
        u.best_value_score AS person_score,
        u.total_scans AS person_scans
      FROM users u
      WHERE u.total_scans > 0
        AND NOT public.is_user_hidden(u.id)
        AND (
          v_viewer IS NULL
          OR NOT EXISTS (
            SELECT 1 FROM public.user_blocks b
            WHERE b.blocker_id = v_viewer AND b.blocked_id = u.id
          )
        )
        AND (
          v_scope = 'global'
          OR (v_scope = 'country' AND u.country = v_country)
          OR (v_scope = 'city' AND u.city = v_city)
        )
    ) ranked
    ORDER BY ranked.place
    LIMIT v_limit
    OFFSET v_offset
  ) page;

  IF NOT FOUND AND v_viewer_rank IS NOT NULL THEN
    RETURN QUERY
    SELECT
      NULL::BIGINT,
      NULL::UUID,
      NULL::TEXT,
      NULL::TEXT,
      NULL::TEXT,
      NULL::NUMERIC,
      NULL::INT,
      v_viewer_rank;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_scoped_restaurant_leaderboard(
  p_period TEXT,
  p_scope TEXT,
  p_limit INT,
  p_offset INT,
  p_country TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL
)
RETURNS TABLE (
  rank BIGINT,
  restaurant_key TEXT,
  city_key TEXT,
  restaurant_name TEXT,
  city TEXT,
  country TEXT,
  score NUMERIC,
  band TEXT,
  confidence TEXT,
  sample_count INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset INT := LEAST(GREATEST(COALESCE(p_offset, 0), 0), 10000);
  v_scope TEXT := lower(btrim(COALESCE(p_scope, 'global')));
  v_period TEXT := lower(btrim(COALESCE(p_period, 'alltime')));
  v_country TEXT;
  v_city TEXT;
  v_city_key TEXT;
  v_viewer UUID := auth.uid();
  v_week DATE := public.bitter_utc_week_start();
  v_min INT := public.restaurant_leaderboard_min_samples();
BEGIN
  IF v_period IS DISTINCT FROM 'weekly' AND v_period IS DISTINCT FROM 'alltime' THEN
    RAISE EXCEPTION 'invalid period';
  END IF;
  IF v_scope IS DISTINCT FROM 'global' AND v_scope IS DISTINCT FROM 'country' AND v_scope IS DISTINCT FROM 'city' THEN
    RAISE EXCEPTION 'invalid scope';
  END IF;

  IF v_viewer IS NOT NULL THEN
    SELECT public.normalize_country_code(u.country), NULLIF(btrim(u.city), '')
    INTO v_country, v_city
    FROM public.users u
    WHERE u.id = v_viewer;
  END IF;
  v_country := COALESCE(public.normalize_country_code(p_country), v_country);
  v_city := COALESCE(NULLIF(btrim(COALESCE(p_city, '')), ''), v_city);
  v_city_key := public.city_key(v_city);

  IF v_scope = 'country' AND v_country IS NULL THEN
    RETURN;
  END IF;
  IF v_scope = 'city' AND (v_city IS NULL OR v_city_key = '') THEN
    RETURN;
  END IF;

  IF v_period = 'weekly' THEN
    RETURN QUERY
    SELECT
      ranked.place,
      ranked.spot_restaurant_key,
      ranked.spot_city_key,
      ranked.spot_name,
      ranked.spot_city,
      ranked.spot_country,
      ranked.spot_score,
      ranked.spot_band,
      ranked.spot_confidence,
      ranked.spot_samples
    FROM (
      SELECT
        ROW_NUMBER() OVER (
          ORDER BY spots.spot_score DESC, spots.spot_restaurant_key, spots.spot_city_key
        ) AS place,
        spots.spot_restaurant_key,
        spots.spot_city_key,
        spots.spot_name,
        spots.spot_city,
        spots.spot_country,
        spots.spot_score,
        spots.spot_band,
        spots.spot_confidence,
        spots.spot_samples
      FROM (
        SELECT
          w.restaurant_key AS spot_restaurant_key,
          w.city_key AS spot_city_key,
          COALESCE(NULLIF(s.restaurant_name, ''), w.restaurant_key) AS spot_name,
          COALESCE(NULLIF(s.city, ''), w.city_key) AS spot_city,
          (
            SELECT r.country
            FROM public.receipts r
            WHERE r.restaurant_key = w.restaurant_key
              AND r.city_key = w.city_key
              AND r.total > 0
              AND r.country IS NOT NULL
              AND NOT public.is_user_hidden(r.user_id)
            GROUP BY r.country
            ORDER BY COUNT(*) DESC, r.country
            LIMIT 1
          ) AS spot_country,
          w.score AS spot_score,
          w.band AS spot_band,
          public.bitter_confidence(w.sample_count) AS spot_confidence,
          w.sample_count AS spot_samples
        FROM public.restaurant_bitter_score_weeks w
        LEFT JOIN public.restaurant_bitter_scores s
          ON s.restaurant_key = w.restaurant_key
         AND s.city_key = w.city_key
        WHERE w.week_start = v_week
          AND w.sample_count >= v_min
          AND public.bitter_confidence(w.sample_count) IN ('med', 'high')
          AND (
            v_scope = 'global'
            OR (v_scope = 'city' AND w.city_key = v_city_key)
            OR (
              v_scope = 'country'
              AND EXISTS (
                SELECT 1
                FROM public.receipts r
                WHERE r.restaurant_key = w.restaurant_key
                  AND r.city_key = w.city_key
                  AND r.total > 0
                  AND r.country = v_country
                  AND NOT public.is_user_hidden(r.user_id)
              )
            )
          )
      ) spots
    ) ranked
    ORDER BY ranked.place
    LIMIT v_limit
    OFFSET v_offset;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ranked.place,
    ranked.spot_restaurant_key,
    ranked.spot_city_key,
    ranked.spot_name,
    ranked.spot_city,
    ranked.spot_country,
    ranked.spot_score,
    ranked.spot_band,
    ranked.spot_confidence,
    ranked.spot_samples
  FROM (
    SELECT
      ROW_NUMBER() OVER (
        ORDER BY spots.spot_score DESC, spots.spot_restaurant_key, spots.spot_city_key
      ) AS place,
      spots.spot_restaurant_key,
      spots.spot_city_key,
      spots.spot_name,
      spots.spot_city,
      spots.spot_country,
      spots.spot_score,
      spots.spot_band,
      spots.spot_confidence,
      spots.spot_samples
    FROM (
      SELECT
        s.restaurant_key AS spot_restaurant_key,
        s.city_key AS spot_city_key,
        s.restaurant_name AS spot_name,
        s.city AS spot_city,
        (
          SELECT r.country
          FROM public.receipts r
          WHERE r.restaurant_key = s.restaurant_key
            AND r.city_key = s.city_key
            AND r.total > 0
            AND r.country IS NOT NULL
            AND NOT public.is_user_hidden(r.user_id)
          GROUP BY r.country
          ORDER BY COUNT(*) DESC, r.country
          LIMIT 1
        ) AS spot_country,
        s.score AS spot_score,
        s.band AS spot_band,
        s.confidence AS spot_confidence,
        s.sample_count AS spot_samples
      FROM public.restaurant_bitter_scores s
      WHERE s.sample_count >= v_min
        AND s.confidence IN ('med', 'high')
        AND (
          v_scope = 'global'
          OR (v_scope = 'city' AND s.city_key = v_city_key)
          OR (
            v_scope = 'country'
            AND EXISTS (
              SELECT 1
              FROM public.receipts r
              WHERE r.restaurant_key = s.restaurant_key
                AND r.city_key = s.city_key
                AND r.total > 0
                AND r.country = v_country
                AND NOT public.is_user_hidden(r.user_id)
            )
          )
        )
    ) spots
  ) ranked
  ORDER BY ranked.place
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_country_code(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restaurant_leaderboard_min_samples() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.normalize_user_country() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_receipt_country() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_scoped_diner_leaderboard(TEXT, TEXT, INT, INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_scoped_restaurant_leaderboard(TEXT, TEXT, INT, INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.normalize_country_code(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.restaurant_leaderboard_min_samples() TO service_role;
GRANT EXECUTE ON FUNCTION public.normalize_user_country() TO service_role;
GRANT EXECUTE ON FUNCTION public.set_receipt_country() TO service_role;
GRANT EXECUTE ON FUNCTION public.list_scoped_diner_leaderboard(TEXT, TEXT, INT, INT, TEXT, TEXT)
  TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_scoped_restaurant_leaderboard(TEXT, TEXT, INT, INT, TEXT, TEXT)
  TO anon, authenticated, service_role;
