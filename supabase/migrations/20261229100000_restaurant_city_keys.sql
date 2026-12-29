/*
  One restaurant key and one city key for every place a restaurant is
  grouped or matched.

  restaurant_key: trim, lowercase, collapse whitespace.
  city_key: the same rule. Leaderboard city matching stays exact.

  Receipts keep the name and city the diner typed. Grouped rows show the
  most common spelling. Crowd prices match on the keys so "Chipotle" and
  "chipotle " share one history. Drafts (total not greater than 0) still
  stay out of crowd totals.

  list_restaurant_spots groups by those keys. Optional city, limit, and
  offset keep the map and crowd picks from downloading every city. A call
  with no arguments still returns every grouped spot.
*/

CREATE OR REPLACE FUNCTION public.restaurant_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT LOWER(REGEXP_REPLACE(BTRIM(COALESCE(p_name, '')), '\s+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.city_key(p_city text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT LOWER(REGEXP_REPLACE(BTRIM(COALESCE(p_city, '')), '\s+', ' ', 'g'));
$$;

REVOKE ALL ON FUNCTION public.restaurant_key(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.city_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restaurant_key(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.city_key(text) TO anon, authenticated, service_role;

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS restaurant_key text
    GENERATED ALWAYS AS (public.restaurant_key(restaurant_name)) STORED,
  ADD COLUMN IF NOT EXISTS city_key text
    GENERATED ALWAYS AS (public.city_key(location_city)) STORED;

ALTER TABLE public.item_medians
  ADD COLUMN IF NOT EXISTS restaurant_key text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city_key text NOT NULL DEFAULT '';

ALTER TABLE public.item_price_history
  ADD COLUMN IF NOT EXISTS restaurant_key text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city_key text NOT NULL DEFAULT '';

UPDATE public.item_medians
SET
  restaurant_key = public.restaurant_key(restaurant_name),
  city_key = public.city_key(city);

UPDATE public.item_price_history
SET
  restaurant_key = public.restaurant_key(restaurant_name),
  city_key = public.city_key(city);

-- Reviews: recompute the key, then keep the newest row when two spellings
-- collapse onto one restaurant for the same diner.
ALTER TABLE public.restaurant_reviews
  DROP CONSTRAINT IF EXISTS restaurant_reviews_user_id_restaurant_key_key;

UPDATE public.restaurant_reviews
SET restaurant_key = public.restaurant_key(restaurant_name);

DELETE FROM public.restaurant_reviews a
USING public.restaurant_reviews b
WHERE a.user_id = b.user_id
  AND a.restaurant_key = b.restaurant_key
  AND a.id <> b.id
  AND (
    a.created_at < b.created_at
    OR (a.created_at = b.created_at AND a.id < b.id)
  );

ALTER TABLE public.restaurant_reviews
  ADD CONSTRAINT restaurant_reviews_user_id_restaurant_key_key
  UNIQUE (user_id, restaurant_key);

CREATE OR REPLACE FUNCTION public.normalize_restaurant_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  author_name TEXT;
BEGIN
  NEW.restaurant_name := TRIM(NEW.restaurant_name);
  NEW.restaurant_key := public.restaurant_key(NEW.restaurant_name);
  NEW.city := COALESCE(TRIM(NEW.city), '');
  NEW.body := TRIM(COALESCE(NEW.body, ''));

  SELECT COALESCE(TRIM(display_name), '')
  INTO author_name
  FROM users
  WHERE id = NEW.user_id;
  NEW.display_name := COALESCE(author_name, '');

  IF NEW.restaurant_key = '' THEN
    RAISE EXCEPTION 'Restaurant name is required';
  END IF;
  IF char_length(NEW.body) > 500 THEN
    RAISE EXCEPTION 'Review is too long';
  END IF;
  IF NEW.receipt_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM receipts
    WHERE id = NEW.receipt_id
      AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Receipt does not belong to you';
  END IF;

  RETURN NEW;
END;
$$;

-- Favorites used the same collapsed key already. Point the trigger at the
-- shared function and collapse any leftover duplicates.
ALTER TABLE public.restaurant_favorites
  DROP CONSTRAINT IF EXISTS restaurant_favorites_pkey;

UPDATE public.restaurant_favorites
SET restaurant_key = public.restaurant_key(restaurant_name);

DELETE FROM public.restaurant_favorites a
USING public.restaurant_favorites b
WHERE a.user_id = b.user_id
  AND a.restaurant_key = b.restaurant_key
  AND (
    a.created_at < b.created_at
    OR (a.created_at = b.created_at AND a.restaurant_name < b.restaurant_name)
  );

ALTER TABLE public.restaurant_favorites
  ADD PRIMARY KEY (user_id, restaurant_key);

CREATE OR REPLACE FUNCTION public.normalize_restaurant_favorite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.restaurant_name := TRIM(REGEXP_REPLACE(COALESCE(NEW.restaurant_name, ''), '\s+', ' ', 'g'));
  NEW.restaurant_key := public.restaurant_key(NEW.restaurant_name);
  IF NEW.restaurant_key = '' THEN
    RAISE EXCEPTION 'Restaurant name is required';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_restaurant_favorite() FROM PUBLIC;

-- Tag votes already stored a collapsed lowercase restaurant. Re-key with
-- the shared function, drop duplicate votes, and rebuild tallies.
ALTER TABLE public.item_tag_votes
  DROP CONSTRAINT IF EXISTS item_tag_votes_user_id_item_name_restaurant_name_tag_key;

UPDATE public.item_tag_votes
SET restaurant_name = public.restaurant_key(restaurant_name);

DELETE FROM public.item_tag_votes a
USING public.item_tag_votes b
WHERE a.user_id = b.user_id
  AND a.item_name = b.item_name
  AND a.restaurant_name = b.restaurant_name
  AND a.tag = b.tag
  AND a.id <> b.id
  AND (
    a.updated_at < b.updated_at
    OR (a.updated_at = b.updated_at AND a.id < b.id)
  );

ALTER TABLE public.item_tag_votes
  ADD CONSTRAINT item_tag_votes_user_id_item_name_restaurant_name_tag_key
  UNIQUE (user_id, item_name, restaurant_name, tag);

CREATE OR REPLACE FUNCTION public.normalize_item_tag_vote()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.item_name := LOWER(REGEXP_REPLACE(TRIM(NEW.item_name), '\s+', ' ', 'g'));
  NEW.restaurant_name := public.restaurant_key(NEW.restaurant_name);
  NEW.tag := LOWER(REGEXP_REPLACE(TRIM(NEW.tag), '\s+', ' ', 'g'));
  IF NEW.item_name = '' OR NEW.tag = '' OR char_length(NEW.tag) > 24 THEN
    RAISE EXCEPTION 'Tag vote is missing a dish or a 1-24 character tag';
  END IF;
  RETURN NEW;
END;
$$;

DELETE FROM public.item_tag_tallies;

INSERT INTO public.item_tag_tallies (item_name, restaurant_name, tag, up_votes, down_votes)
SELECT
  item_name,
  restaurant_name,
  tag,
  COUNT(DISTINCT user_id) FILTER (WHERE vote = 1),
  COUNT(DISTINCT user_id) FILTER (WHERE vote = -1)
FROM public.item_tag_votes
GROUP BY item_name, restaurant_name, tag;

CREATE OR REPLACE FUNCTION public.sync_item_tag_vote_counts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item_key TEXT;
  restaurant_key TEXT;
  tag_key TEXT;
BEGIN
  item_key := COALESCE(NEW.item_name, OLD.item_name);
  restaurant_key := COALESCE(NEW.restaurant_name, OLD.restaurant_name);
  tag_key := COALESCE(NEW.tag, OLD.tag);

  INSERT INTO item_tag_tallies (item_name, restaurant_name, tag, up_votes, down_votes)
  VALUES (item_key, restaurant_key, tag_key, 0, 0)
  ON CONFLICT (item_name, restaurant_name, tag)
  DO UPDATE SET updated_at = item_tag_tallies.updated_at;

  UPDATE item_tag_tallies
  SET
    up_votes = (
      SELECT COUNT(DISTINCT user_id)
      FROM item_tag_votes
      WHERE item_name = item_key
        AND restaurant_name = restaurant_key
        AND tag = tag_key
        AND vote = 1
    ),
    down_votes = (
      SELECT COUNT(DISTINCT user_id)
      FROM item_tag_votes
      WHERE item_name = item_key
        AND restaurant_name = restaurant_key
        AND tag = tag_key
        AND vote = -1
    ),
    updated_at = now()
  WHERE item_name = item_key
    AND restaurant_name = restaurant_key
    AND tag = tag_key;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP FUNCTION IF EXISTS public.refresh_item_crowd(TEXT, TEXT, TEXT, TEXT, TEXT, DATE);

CREATE OR REPLACE FUNCTION public.refresh_item_crowd(
  p_item TEXT,
  p_restaurant_key TEXT,
  p_city_key TEXT,
  p_week DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  display_restaurant TEXT;
  display_city TEXT;
BEGIN
  IF p_item IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(
    (
      SELECT r.restaurant_name
      FROM receipts r
      WHERE r.restaurant_key = COALESCE(p_restaurant_key, '')
        AND r.city_key = COALESCE(p_city_key, '')
        AND r.total > 0
      GROUP BY r.restaurant_name
      ORDER BY COUNT(*) DESC, r.restaurant_name
      LIMIT 1
    ),
    ''
  )
  INTO display_restaurant;

  SELECT COALESCE(
    (
      SELECT COALESCE(r.location_city, '')
      FROM receipts r
      WHERE r.restaurant_key = COALESCE(p_restaurant_key, '')
        AND r.city_key = COALESCE(p_city_key, '')
        AND r.total > 0
      GROUP BY COALESCE(r.location_city, '')
      ORDER BY COUNT(*) DESC, COALESCE(r.location_city, '')
      LIMIT 1
    ),
    ''
  )
  INTO display_city;

  DELETE FROM item_medians
  WHERE item_name = p_item
    AND restaurant_key = COALESCE(p_restaurant_key, '')
    AND city_key = COALESCE(p_city_key, '');

  INSERT INTO item_medians (
    item_name,
    restaurant_name,
    restaurant_key,
    city,
    city_key,
    median_price,
    average_price,
    median_calories,
    sample_count
  )
  SELECT
    LOWER(TRIM(li.item_name)),
    display_restaurant,
    COALESCE(p_restaurant_key, ''),
    display_city,
    COALESCE(p_city_key, ''),
    ROUND(AVG(li.price), 2),
    ROUND(AVG(li.price), 2),
    COALESCE(ROUND(AVG(li.calories))::INT, 0),
    COUNT(*)::INT
  FROM line_items li
  JOIN receipts r ON r.id = li.receipt_id
  WHERE LOWER(TRIM(li.item_name)) = p_item
    AND r.restaurant_key = COALESCE(p_restaurant_key, '')
    AND r.city_key = COALESCE(p_city_key, '')
    AND r.total > 0
  GROUP BY 1;

  IF p_item = '' OR p_week IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM item_price_history
  WHERE item_name = p_item
    AND restaurant_key = COALESCE(p_restaurant_key, '')
    AND city_key = COALESCE(p_city_key, '')
    AND week_start = p_week;

  INSERT INTO item_price_history (
    item_name,
    restaurant_name,
    restaurant_key,
    city,
    city_key,
    week_start,
    average_price,
    sample_count
  )
  SELECT
    LOWER(TRIM(li.item_name)),
    display_restaurant,
    COALESCE(p_restaurant_key, ''),
    display_city,
    COALESCE(p_city_key, ''),
    date_trunc('week', COALESCE(r.created_at, now()))::date,
    ROUND(AVG(li.price), 2),
    COUNT(*)::INT
  FROM line_items li
  JOIN receipts r ON r.id = li.receipt_id
  WHERE LOWER(TRIM(li.item_name)) = p_item
    AND r.restaurant_key = COALESCE(p_restaurant_key, '')
    AND r.city_key = COALESCE(p_city_key, '')
    AND date_trunc('week', COALESCE(r.created_at, now()))::date = p_week
    AND r.total > 0
    AND li.price IS NOT NULL
  GROUP BY 1, 6;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_line_item_crowd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_id UUID;
  item_name TEXT;
  restaurant_key TEXT;
  city_key TEXT;
  bucket DATE;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    receipt_id := OLD.receipt_id;
    item_name := LOWER(TRIM(COALESCE(OLD.item_name, '')));
    SELECT
      r.restaurant_key,
      r.city_key,
      date_trunc('week', COALESCE(r.created_at, now()))::date
    INTO restaurant_key, city_key, bucket
    FROM receipts r
    WHERE r.id = receipt_id;

    IF FOUND THEN
      PERFORM refresh_item_crowd(item_name, restaurant_key, city_key, bucket);
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    receipt_id := NEW.receipt_id;
    item_name := LOWER(TRIM(COALESCE(NEW.item_name, '')));
    SELECT
      r.restaurant_key,
      r.city_key,
      date_trunc('week', COALESCE(r.created_at, now()))::date
    INTO restaurant_key, city_key, bucket
    FROM receipts r
    WHERE r.id = receipt_id;

    IF FOUND THEN
      PERFORM refresh_item_crowd(item_name, restaurant_key, city_key, bucket);
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_receipt_crowd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item_name TEXT;
BEGIN
  IF COALESCE(OLD.restaurant_key, '') IS NOT DISTINCT FROM COALESCE(NEW.restaurant_key, '')
    AND COALESCE(OLD.city_key, '') IS NOT DISTINCT FROM COALESCE(NEW.city_key, '')
    AND OLD.total IS NOT DISTINCT FROM NEW.total
    AND date_trunc('week', COALESCE(OLD.created_at, now()))
      IS NOT DISTINCT FROM date_trunc('week', COALESCE(NEW.created_at, now()))
  THEN
    RETURN NEW;
  END IF;

  FOR item_name IN
    SELECT DISTINCT LOWER(TRIM(COALESCE(li.item_name, '')))
    FROM line_items li
    WHERE li.receipt_id = NEW.id
  LOOP
    PERFORM refresh_item_crowd(
      item_name,
      COALESCE(OLD.restaurant_key, ''),
      COALESCE(OLD.city_key, ''),
      date_trunc('week', COALESCE(OLD.created_at, now()))::date
    );
    PERFORM refresh_item_crowd(
      item_name,
      COALESCE(NEW.restaurant_key, ''),
      COALESCE(NEW.city_key, ''),
      date_trunc('week', COALESCE(NEW.created_at, now()))::date
    );
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_item_crowd(TEXT, TEXT, TEXT, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_line_item_crowd() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_receipt_crowd() FROM PUBLIC, anon, authenticated;

DROP INDEX IF EXISTS public.idx_item_medians_unique;
ALTER TABLE public.item_price_history
  DROP CONSTRAINT IF EXISTS item_price_history_item_name_restaurant_name_city_week_star_key;

-- Rebuild crowd prices from scored receipts so variant spellings collapse.
DELETE FROM public.item_medians;
DELETE FROM public.item_price_history;

DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT DISTINCT
      LOWER(TRIM(li.item_name)) AS item_name,
      r.restaurant_key,
      r.city_key,
      date_trunc('week', COALESCE(r.created_at, now()))::date AS week_start
    FROM line_items li
    JOIN receipts r ON r.id = li.receipt_id
    WHERE r.total > 0
  LOOP
    PERFORM public.refresh_item_crowd(
      rec.item_name,
      rec.restaurant_key,
      rec.city_key,
      rec.week_start
    );
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX idx_item_medians_unique
  ON public.item_medians (item_name, restaurant_key, city_key);

CREATE UNIQUE INDEX IF NOT EXISTS idx_item_price_history_unique_keys
  ON public.item_price_history (item_name, restaurant_key, city_key, week_start);

DROP FUNCTION IF EXISTS public.list_restaurant_spots();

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
AS $$
  WITH scored AS (
    SELECT
      r.restaurant_name,
      COALESCE(r.location_city, '') AS location_city,
      r.restaurant_key,
      r.city_key,
      r.location_lat,
      r.location_lng,
      r.calories_per_dollar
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
  pins AS (
    SELECT DISTINCT ON (restaurant_key, city_key)
      restaurant_key,
      city_key,
      location_lat,
      location_lng
    FROM scored
    WHERE location_lat IS NOT NULL
      AND location_lng IS NOT NULL
    ORDER BY restaurant_key, city_key, calories_per_dollar DESC NULLS LAST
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

REVOKE ALL ON FUNCTION public.list_restaurant_spots(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_restaurant_spots(text, integer, integer) TO anon, authenticated;
