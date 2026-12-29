/*
  Security hardening, least-privilege grants, and text-length checks.

  Audit of migrations through 20261229125000_bitter_weekly_discover:
  - Every public table already had RLS. Policies stay in place.
  - Older tables still granted TRUNCATE, REFERENCES, and TRIGGER to
    anon and authenticated. TRUNCATE is not covered by RLS.
  - Many SECURITY DEFINER helpers, including set_content_hidden and
    content_target_owner, were executable by anon. set_content_hidden
    writes hidden_at and did not check the caller.
  - A signed-in diner could UPDATE total_scans and best_value_score.
  - refresh_bitter_scores_compute used temp tables that db lint cannot
    see. The same math now uses CTEs.
  - extensions.grant_pg_net_access is owned by supabase_admin, so this
    migration cannot alter it. App functions keep search_path pinned.

  Text cleanup runs before the new CHECK constraints:
  - username, display_name: trim, empty username becomes diner_<id>,
    cap 64. Colliding usernames get an 8-character id suffix.
  - display_name empty after trim becomes the username.
  - bio cap 280, city cap 80, avatar_url cap 500.
  - restaurant and item names cap 80, captions and bios 280.
  - The username unique constraint is dropped while usernames are
    trimmed and capped, then restored, so collisions are resolved by
    the suffix step instead of aborting the migration.
  - When capping makes two rows share a unique key (one diner's
    favorites or reviews for the same restaurant key, one diner's tag
    votes for the same dish/restaurant/tag, or crowd aggregate rows),
    the newest row is kept and the older duplicates are removed. Tally
    counts are recomputed from the remaining votes.
  - Existing comment, review, note, tag, and report-note caps stay.
  - Report reasons stay the existing enum check.
*/

-- ---------------------------------------------------------------------------
-- Clean user-entered text before CHECK constraints.
-- ---------------------------------------------------------------------------

-- Trimming or capping can make two usernames equal. Drop the unique
-- constraint first so the suffix step below can resolve those collisions.
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_username_key;

UPDATE public.users
SET username = COALESCE(NULLIF(btrim(username), ''), 'diner_' || substr(replace(id::text, '-', ''), 1, 8));

UPDATE public.users
SET username = left(username, 64)
WHERE char_length(username) > 64;

DO $$
DECLARE
  rec record;
  candidate text;
  n integer;
BEGIN
  LOOP
    SELECT u.id, u.username
    INTO rec
    FROM public.users u
    WHERE EXISTS (
      SELECT 1 FROM public.users o
      WHERE o.username = u.username AND o.id <> u.id
    )
    ORDER BY u.created_at DESC, u.id DESC
    LIMIT 1;

    EXIT WHEN NOT FOUND;

    n := 0;
    LOOP
      n := n + 1;
      candidate := left(rec.username, 55) || '_' || substr(replace(rec.id::text, '-', ''), 1, 8);
      IF n > 1 THEN
        candidate := left(candidate, 64 - char_length(n::text) - 1) || '_' || n::text;
      END IF;
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.users o
        WHERE o.username = candidate AND o.id <> rec.id
      );
    END LOOP;

    UPDATE public.users
    SET username = candidate
    WHERE id = rec.id;
  END LOOP;
END $$;

ALTER TABLE public.users ADD CONSTRAINT users_username_key UNIQUE (username);

UPDATE public.users
SET display_name = left(COALESCE(NULLIF(btrim(display_name), ''), username), 64)
WHERE display_name IS NULL
   OR display_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(display_name), ''), username), 64);

UPDATE public.users SET bio = left(bio, 280) WHERE bio IS NOT NULL AND char_length(bio) > 280;
UPDATE public.users SET city = left(btrim(city), 80) WHERE city IS NOT NULL AND (city IS DISTINCT FROM left(btrim(city), 80));
UPDATE public.users SET avatar_url = left(avatar_url, 500) WHERE avatar_url IS NOT NULL AND char_length(avatar_url) > 500;

UPDATE public.receipts
SET restaurant_name = left(COALESCE(NULLIF(btrim(restaurant_name), ''), 'New Receipt'), 80)
WHERE restaurant_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(restaurant_name), ''), 'New Receipt'), 80);

UPDATE public.receipts
SET location_city = left(btrim(location_city), 80)
WHERE location_city IS NOT NULL AND location_city IS DISTINCT FROM left(btrim(location_city), 80);

UPDATE public.receipts SET image_url = left(image_url, 500) WHERE image_url IS NOT NULL AND char_length(image_url) > 500;
UPDATE public.receipts SET raw_ocr_text = left(raw_ocr_text, 20000) WHERE raw_ocr_text IS NOT NULL AND char_length(raw_ocr_text) > 20000;

UPDATE public.line_items
SET item_name = left(COALESCE(NULLIF(btrim(item_name), ''), 'Item'), 80)
WHERE item_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(item_name), ''), 'Item'), 80);

UPDATE public.posts SET caption = left(caption, 280) WHERE caption IS NOT NULL AND char_length(caption) > 280;
UPDATE public.posts SET image_url = left(image_url, 500) WHERE image_url IS NOT NULL AND char_length(image_url) > 500;

UPDATE public.post_comments
SET display_name = left(COALESCE(NULLIF(btrim(display_name), ''), 'Diner'), 64)
WHERE display_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(display_name), ''), 'Diner'), 64);

-- Capping can map two reviews by one diner onto the same restaurant key.
DELETE FROM public.restaurant_reviews r
WHERE EXISTS (
  SELECT 1
  FROM public.restaurant_reviews o
  WHERE o.user_id = r.user_id
    AND public.restaurant_key(left(COALESCE(NULLIF(btrim(o.restaurant_name), ''), 'Restaurant'), 80))
      = public.restaurant_key(left(COALESCE(NULLIF(btrim(r.restaurant_name), ''), 'Restaurant'), 80))
    AND (o.updated_at, o.id) > (r.updated_at, r.id)
);

UPDATE public.restaurant_reviews
SET restaurant_name = left(COALESCE(NULLIF(btrim(restaurant_name), ''), 'Restaurant'), 80)
WHERE restaurant_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(restaurant_name), ''), 'Restaurant'), 80);

UPDATE public.restaurant_reviews
SET city = left(btrim(city), 80)
WHERE city IS DISTINCT FROM left(btrim(city), 80);

UPDATE public.restaurant_reviews
SET display_name = left(COALESCE(NULLIF(btrim(display_name), ''), 'Diner'), 64)
WHERE display_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(display_name), ''), 'Diner'), 64);

UPDATE public.restaurant_reviews SET body = left(body, 500) WHERE char_length(body) > 500;

-- Capping can map two favorites of one diner onto the same restaurant key.
DELETE FROM public.restaurant_favorites f
WHERE EXISTS (
  SELECT 1
  FROM public.restaurant_favorites o
  WHERE o.user_id = f.user_id
    AND public.restaurant_key(left(COALESCE(NULLIF(btrim(o.restaurant_name), ''), 'Restaurant'), 80))
      = public.restaurant_key(left(COALESCE(NULLIF(btrim(f.restaurant_name), ''), 'Restaurant'), 80))
    AND (o.created_at, o.restaurant_key) > (f.created_at, f.restaurant_key)
);

UPDATE public.restaurant_favorites
SET restaurant_name = left(COALESCE(NULLIF(btrim(restaurant_name), ''), 'Restaurant'), 80)
WHERE restaurant_name IS DISTINCT FROM left(COALESCE(NULLIF(btrim(restaurant_name), ''), 'Restaurant'), 80);

UPDATE public.item_tags
SET tag = left(tag, 24)
WHERE char_length(tag) > 24;

-- Capping can map two votes by one diner onto the same dish, restaurant, and tag.
DELETE FROM public.item_tag_votes v
WHERE EXISTS (
  SELECT 1
  FROM public.item_tag_votes o
  WHERE o.user_id = v.user_id
    AND left(o.item_name, 80) = left(v.item_name, 80)
    AND left(o.restaurant_name, 80) = left(v.restaurant_name, 80)
    AND left(o.tag, 24) = left(v.tag, 24)
    AND (o.updated_at, o.id) > (v.updated_at, v.id)
);

UPDATE public.item_tag_votes
SET item_name = left(item_name, 80),
    restaurant_name = left(restaurant_name, 80),
    tag = left(tag, 24)
WHERE char_length(item_name) > 80 OR char_length(restaurant_name) > 80 OR char_length(tag) > 24;

UPDATE public.meal_ratings SET note = left(note, 280) WHERE note IS NOT NULL AND char_length(note) > 280;
UPDATE public.content_reports SET note = left(note, 280) WHERE note IS NOT NULL AND char_length(note) > 280;

-- Crowd tables store names copied from receipts.
-- Capping can map two crowd rows onto the same unique key. Keep the row
-- with the most samples (then the most recent) and drop the others.
DELETE FROM public.item_medians m
WHERE EXISTS (
  SELECT 1
  FROM public.item_medians o
  WHERE left(o.item_name, 80) = left(m.item_name, 80)
    AND o.restaurant_key = m.restaurant_key
    AND o.city_key = m.city_key
    AND (COALESCE(o.sample_count, 0), COALESCE(o.last_updated, '-infinity'::timestamptz), o.id) > (COALESCE(m.sample_count, 0), COALESCE(m.last_updated, '-infinity'::timestamptz), m.id)
);

UPDATE public.item_medians
SET item_name = left(item_name, 80),
    restaurant_name = left(restaurant_name, 80),
    city = left(city, 80)
WHERE char_length(item_name) > 80
   OR (restaurant_name IS NOT NULL AND char_length(restaurant_name) > 80)
   OR (city IS NOT NULL AND char_length(city) > 80);

DELETE FROM public.item_price_history h
WHERE EXISTS (
  SELECT 1
  FROM public.item_price_history o
  WHERE left(o.item_name, 80) = left(h.item_name, 80)
    AND o.restaurant_key = h.restaurant_key
    AND o.city_key = h.city_key
    AND o.week_start = h.week_start
    AND (o.sample_count, o.updated_at, o.id) > (h.sample_count, h.updated_at, h.id)
);

UPDATE public.item_price_history
SET item_name = left(item_name, 80),
    restaurant_name = left(restaurant_name, 80),
    city = left(city, 80)
WHERE char_length(item_name) > 80
   OR char_length(restaurant_name) > 80
   OR char_length(city) > 80;

DELETE FROM public.item_tag_tallies t
WHERE EXISTS (
  SELECT 1
  FROM public.item_tag_tallies o
  WHERE left(o.item_name, 80) = left(t.item_name, 80)
    AND left(o.restaurant_name, 80) = left(t.restaurant_name, 80)
    AND left(o.tag, 24) = left(t.tag, 24)
    AND (o.updated_at, o.id) > (t.updated_at, t.id)
);

UPDATE public.item_tag_tallies
SET item_name = left(item_name, 80),
    restaurant_name = left(restaurant_name, 80),
    tag = left(tag, 24)
WHERE char_length(item_name) > 80 OR char_length(restaurant_name) > 80 OR char_length(tag) > 24;

-- Recount tallies from the votes that remain after capping.
UPDATE public.item_tag_tallies t
SET
  up_votes = (
    SELECT COUNT(DISTINCT v.user_id)
    FROM public.item_tag_votes v
    WHERE v.item_name = t.item_name
      AND v.restaurant_name = t.restaurant_name
      AND v.tag = t.tag
      AND v.vote = 1
  ),
  down_votes = (
    SELECT COUNT(DISTINCT v.user_id)
    FROM public.item_tag_votes v
    WHERE v.item_name = t.item_name
      AND v.restaurant_name = t.restaurant_name
      AND v.tag = t.tag
      AND v.vote = -1
  );

-- ---------------------------------------------------------------------------
-- CHECK constraints matching client limits.
-- ---------------------------------------------------------------------------

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_username_len,
  DROP CONSTRAINT IF EXISTS users_display_name_len,
  DROP CONSTRAINT IF EXISTS users_bio_len,
  DROP CONSTRAINT IF EXISTS users_city_len,
  DROP CONSTRAINT IF EXISTS users_avatar_url_len;
ALTER TABLE public.users
  ADD CONSTRAINT users_username_len CHECK (char_length(btrim(username)) BETWEEN 1 AND 64),
  ADD CONSTRAINT users_display_name_len CHECK (display_name IS NULL OR char_length(display_name) <= 64),
  ADD CONSTRAINT users_bio_len CHECK (bio IS NULL OR char_length(bio) <= 280),
  ADD CONSTRAINT users_city_len CHECK (city IS NULL OR char_length(city) <= 80),
  ADD CONSTRAINT users_avatar_url_len CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 500);

ALTER TABLE public.receipts
  DROP CONSTRAINT IF EXISTS receipts_restaurant_name_len,
  DROP CONSTRAINT IF EXISTS receipts_location_city_len,
  DROP CONSTRAINT IF EXISTS receipts_image_url_len,
  DROP CONSTRAINT IF EXISTS receipts_raw_ocr_text_len;
ALTER TABLE public.receipts
  ADD CONSTRAINT receipts_restaurant_name_len CHECK (char_length(btrim(restaurant_name)) BETWEEN 1 AND 80),
  ADD CONSTRAINT receipts_location_city_len CHECK (location_city IS NULL OR char_length(location_city) <= 80),
  ADD CONSTRAINT receipts_image_url_len CHECK (image_url IS NULL OR char_length(image_url) <= 500),
  ADD CONSTRAINT receipts_raw_ocr_text_len CHECK (raw_ocr_text IS NULL OR char_length(raw_ocr_text) <= 20000);

ALTER TABLE public.line_items
  DROP CONSTRAINT IF EXISTS line_items_item_name_len;
ALTER TABLE public.line_items
  ADD CONSTRAINT line_items_item_name_len CHECK (char_length(btrim(item_name)) BETWEEN 1 AND 80);

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_caption_len,
  DROP CONSTRAINT IF EXISTS posts_image_url_len;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_caption_len CHECK (caption IS NULL OR char_length(caption) <= 280),
  ADD CONSTRAINT posts_image_url_len CHECK (image_url IS NULL OR char_length(image_url) <= 500);

ALTER TABLE public.post_comments
  DROP CONSTRAINT IF EXISTS post_comments_display_name_len;
ALTER TABLE public.post_comments
  ADD CONSTRAINT post_comments_display_name_len CHECK (char_length(display_name) BETWEEN 1 AND 64);

ALTER TABLE public.restaurant_reviews
  DROP CONSTRAINT IF EXISTS restaurant_reviews_restaurant_name_len,
  DROP CONSTRAINT IF EXISTS restaurant_reviews_city_len,
  DROP CONSTRAINT IF EXISTS restaurant_reviews_display_name_len;
ALTER TABLE public.restaurant_reviews
  ADD CONSTRAINT restaurant_reviews_restaurant_name_len CHECK (char_length(btrim(restaurant_name)) BETWEEN 1 AND 80),
  ADD CONSTRAINT restaurant_reviews_city_len CHECK (char_length(city) <= 80),
  ADD CONSTRAINT restaurant_reviews_display_name_len CHECK (char_length(display_name) BETWEEN 1 AND 64);

ALTER TABLE public.restaurant_favorites
  DROP CONSTRAINT IF EXISTS restaurant_favorites_restaurant_name_len;
ALTER TABLE public.restaurant_favorites
  ADD CONSTRAINT restaurant_favorites_restaurant_name_len CHECK (char_length(btrim(restaurant_name)) BETWEEN 1 AND 80);

ALTER TABLE public.item_tags
  DROP CONSTRAINT IF EXISTS item_tags_tag_len;
ALTER TABLE public.item_tags
  ADD CONSTRAINT item_tags_tag_len CHECK (char_length(tag) BETWEEN 1 AND 24);

ALTER TABLE public.item_tag_votes
  DROP CONSTRAINT IF EXISTS item_tag_votes_item_name_len,
  DROP CONSTRAINT IF EXISTS item_tag_votes_restaurant_name_len,
  DROP CONSTRAINT IF EXISTS item_tag_votes_tag_len;
ALTER TABLE public.item_tag_votes
  ADD CONSTRAINT item_tag_votes_item_name_len CHECK (char_length(item_name) BETWEEN 1 AND 80),
  ADD CONSTRAINT item_tag_votes_restaurant_name_len CHECK (char_length(restaurant_name) BETWEEN 1 AND 80),
  ADD CONSTRAINT item_tag_votes_tag_len CHECK (char_length(tag) BETWEEN 1 AND 24);

-- ---------------------------------------------------------------------------
-- Lock derived profile stats the same way premium is locked.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.lock_profile_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.total_scans := 0;
      NEW.best_value_score := 0;
      NEW.leaderboard_rank := NULL;
    ELSE
      NEW.total_scans := OLD.total_scans;
      NEW.best_value_score := OLD.best_value_score;
      NEW.leaderboard_rank := OLD.leaderboard_rank;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lock_profile_stats ON public.users;
CREATE TRIGGER lock_profile_stats
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_profile_stats();

-- Recalculate writes these columns as the table owner through a definer
-- trigger. auth.role() inside that trigger is still the client role, so
-- the lock would undo the recount. Allow the recount by using a
-- transaction flag set by recalculate_user_stats.
CREATE OR REPLACE FUNCTION public.lock_profile_stats()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('app.stats_write', true) IS NOT DISTINCT FROM 'on' THEN
    RETURN NEW;
  END IF;
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.total_scans := 0;
      NEW.best_value_score := 0;
      NEW.leaderboard_rank := NULL;
    ELSE
      NEW.total_scans := OLD.total_scans;
      NEW.best_value_score := OLD.best_value_score;
      NEW.leaderboard_rank := OLD.leaderboard_rank;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Least-privilege table grants. RLS still decides rows.
-- ---------------------------------------------------------------------------

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT SELECT (
  id, username, display_name, avatar_url, city, total_scans, best_value_score,
  leaderboard_rank, created_at, updated_at, hidden_at
) ON TABLE public.users TO anon, authenticated;
GRANT INSERT (id, username, display_name, avatar_url, bio, city, dietary_preferences, time_zone)
  ON TABLE public.users TO authenticated;
GRANT UPDATE (username, display_name, avatar_url, bio, city, dietary_preferences, time_zone)
  ON TABLE public.users TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.receipts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.line_items TO authenticated;

GRANT SELECT ON TABLE public.posts TO anon, authenticated;
GRANT INSERT, DELETE ON TABLE public.posts TO authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE public.post_comments TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.post_likes TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.user_follows TO authenticated;
GRANT SELECT, UPDATE ON TABLE public.notifications TO authenticated;

GRANT SELECT ON TABLE public.badges TO anon, authenticated;
GRANT SELECT ON TABLE public.user_badges TO anon, authenticated;

GRANT SELECT ON TABLE public.item_medians TO anon, authenticated;
GRANT SELECT ON TABLE public.item_price_history TO anon, authenticated;
GRANT SELECT ON TABLE public.item_tag_tallies TO anon, authenticated;
GRANT SELECT ON TABLE public.item_tags TO anon, authenticated;
GRANT INSERT ON TABLE public.item_tags TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.item_tag_votes TO authenticated;

GRANT SELECT ON TABLE public.restaurant_reviews TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.restaurant_reviews TO authenticated;

GRANT SELECT, INSERT, DELETE ON TABLE public.restaurant_favorites TO authenticated;
GRANT SELECT, INSERT ON TABLE public.content_reports TO authenticated;
GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.user_blocks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.meal_ratings TO authenticated;

GRANT INSERT ON TABLE public.app_errors TO anon, authenticated;

GRANT SELECT ON TABLE public.restaurant_bitter_scores TO anon, authenticated;
GRANT SELECT ON TABLE public.item_bitter_scores TO anon, authenticated;
GRANT SELECT ON TABLE public.restaurant_bitter_score_weeks TO anon, authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- Future functions created by postgres should not become client-callable
-- unless a later migration grants EXECUTE explicitly. Every RPC the app
-- calls today is granted below.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- Function EXECUTE: clients keep only the RPCs the app calls, plus helpers
-- that RLS policies and generated columns need.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    LEFT JOIN pg_depend dep
      ON dep.objid = p.oid
     AND dep.deptype = 'e'
     AND dep.classid = 'pg_proc'::regclass
    WHERE n.nspname = 'public'
      AND dep.objid IS NULL
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn);
  END LOOP;
END $$;

GRANT EXECUTE ON FUNCTION public.restaurant_key(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.city_key(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.item_key(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_user_hidden(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.own_time_zone() TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.list_leaderboard(text, text, integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_restaurant_spots(text, integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_restaurant_review_summary(text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_restaurant_rating_summary(text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_item_rating_summaries(text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_discover_cities() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_discover_restaurants(text, text, integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_city_restaurants(text, text, integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_restaurant_bitter_weeks(text, text) TO anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.get_own_profile() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_own_account() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.replace_receipt_line_items(uuid, jsonb) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.find_possible_duplicate_receipts(text, text, numeric, date, text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_scanned_restaurant_names() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_moderator() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_open_content_reports(integer, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.hide_content_target(text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unhide_content_target(text, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.review_content_reports(text, uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.recalculate_user_stats()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  target_user_id UUID;
  scan_count INT;
  best_score DECIMAL;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_user_id := OLD.user_id;
  ELSE
    target_user_id := NEW.user_id;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(target_user_id::text));

  SELECT
    COUNT(*),
    COALESCE(MAX(calories_per_dollar), 0)
  INTO scan_count, best_score
  FROM receipts
  WHERE user_id = target_user_id
    AND total > 0;

  PERFORM set_config('app.stats_write', 'on', true);
  UPDATE users
  SET
    total_scans = scan_count,
    best_value_score = best_score,
    leaderboard_rank = NULL
  WHERE id = target_user_id;
  PERFORM set_config('app.stats_write', 'off', true);

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.recalculate_user_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recalculate_user_stats() TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores_compute(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  sparse_min integer := public.bitter_city_sparse_min();
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(872314, 1);

  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
    IF COALESCE(array_length(cities, 1), 0) = 0 THEN
      RETURN;
    END IF;
  END IF;

  DELETE FROM public.restaurant_bitter_scores
  WHERE NOT scoped OR city_key = ANY (cities);

  INSERT INTO public.restaurant_bitter_scores (
    restaurant_key, city_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, updated_at
  )
  WITH bitter_receipts AS (
    SELECT
      r.id,
      r.user_id,
      r.restaurant_name,
      COALESCE(r.location_city, '') AS city,
      COALESCE(r.restaurant_key, '') AS restaurant_key,
      COALESCE(r.city_key, '') AS city_key,
      COALESCE(
        r.calories_per_dollar,
        CASE WHEN r.total > 0 THEN r.total_calories / r.total ELSE NULL END
      ) AS calories_per_dollar
    FROM public.receipts r
    WHERE r.total > 0
      AND NOT public.is_user_hidden(r.user_id)
      AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
  ),
  bitter_restaurant_groups AS (
    SELECT
      b.restaurant_key,
      b.city_key,
      (
        SELECT x.restaurant_name
        FROM bitter_receipts x
        WHERE x.restaurant_key = b.restaurant_key
          AND x.city_key = b.city_key
        GROUP BY x.restaurant_name
        ORDER BY COUNT(*) DESC, x.restaurant_name
        LIMIT 1
      ) AS restaurant_name,
      (
        SELECT x.city
        FROM bitter_receipts x
        WHERE x.restaurant_key = b.restaurant_key
          AND x.city_key = b.city_key
        GROUP BY x.city
        ORDER BY COUNT(*) DESC, x.city
        LIMIT 1
      ) AS city,
      AVG(b.calories_per_dollar) AS avg_value,
      COUNT(*)::integer AS receipt_count,
      ARRAY_AGG(b.calories_per_dollar) AS value_samples
    FROM bitter_receipts b
    WHERE b.calories_per_dollar IS NOT NULL
    GROUP BY b.restaurant_key, b.city_key
  ),
  bitter_restaurant_raw AS (
    SELECT
      g.restaurant_key,
      g.city_key,
      g.restaurant_name,
      g.city,
      g.receipt_count,
      public.bitter_percentile(
        g.avg_value,
        ARRAY(
          SELECT peer.avg_value
          FROM bitter_restaurant_groups peer
          WHERE peer.city_key = g.city_key
        )
      ) AS value_score,
      public.bitter_scale_rating(AVG(mr.taste)) AS taste_score,
      public.bitter_scale_rating(AVG(mr.quality)) AS quality_score,
      public.bitter_scale_rating(AVG(mr.portion)) AS portion_score,
      CASE
        WHEN COUNT(mr.would_order_again) = 0 THEN NULL
        ELSE (100.0 * COUNT(*) FILTER (WHERE mr.would_order_again IS TRUE)
          / COUNT(mr.would_order_again))
      END AS would_order_again_score,
      public.bitter_consistency(
        ARRAY(
          SELECT public.bitter_percentile(
            sample,
            ARRAY(
              SELECT city_sample.calories_per_dollar
              FROM bitter_receipts city_sample
              WHERE city_sample.city_key = g.city_key
                AND city_sample.calories_per_dollar IS NOT NULL
            )
          )
          FROM unnest(g.value_samples) AS sample
        ) || ARRAY(
          SELECT public.bitter_scale_rating(taste_row.taste)
          FROM public.meal_ratings taste_row
          WHERE taste_row.restaurant_key = g.restaurant_key
            AND taste_row.city_key = g.city_key
            AND taste_row.item_key IS NULL
            AND taste_row.taste IS NOT NULL
            AND NOT public.is_user_hidden(taste_row.user_id)
        )
      ) AS consistency_score,
      GREATEST(g.receipt_count, COUNT(mr.id)::integer) AS sample_count
    FROM bitter_restaurant_groups g
    LEFT JOIN public.meal_ratings mr
      ON mr.restaurant_key = g.restaurant_key
     AND mr.city_key = g.city_key
     AND mr.item_key IS NULL
     AND NOT public.is_user_hidden(mr.user_id)
    GROUP BY
      g.restaurant_key, g.city_key, g.restaurant_name, g.city,
      g.receipt_count, g.avg_value, g.value_samples
  ),
  bitter_restaurant_combined AS (
    SELECT
      raw.*,
      public.bitter_combine(
        raw.value_score, raw.taste_score, raw.quality_score,
        raw.portion_score, raw.would_order_again_score, raw.consistency_score
      ) AS raw_score
    FROM bitter_restaurant_raw raw
  )
  SELECT
    c.restaurant_key,
    c.city_key,
    COALESCE(c.restaurant_name, ''),
    COALESCE(c.city, ''),
    ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1),
    c.raw_score,
    public.bitter_band(ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1)),
    public.bitter_confidence(c.sample_count),
    c.sample_count,
    CASE WHEN c.value_score IS NULL THEN NULL ELSE ROUND(c.value_score::numeric, 1) END,
    CASE WHEN c.taste_score IS NULL THEN NULL ELSE ROUND(c.taste_score::numeric, 1) END,
    CASE WHEN c.quality_score IS NULL THEN NULL ELSE ROUND(c.quality_score::numeric, 1) END,
    CASE WHEN c.portion_score IS NULL THEN NULL ELSE ROUND(c.portion_score::numeric, 1) END,
    CASE WHEN c.would_order_again_score IS NULL THEN NULL ELSE ROUND(c.would_order_again_score::numeric, 1) END,
    CASE WHEN c.consistency_score IS NULL THEN NULL ELSE ROUND(c.consistency_score::numeric, 1) END,
    prior.prior_mean,
    public.bitter_prior_weight(),
    now()
  FROM bitter_restaurant_combined c
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN (
        SELECT COUNT(*) FROM bitter_restaurant_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      ) >= sparse_min THEN (
        SELECT AVG(city_row.raw_score)
        FROM bitter_restaurant_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      )
      ELSE (
        SELECT SUM(global_row.raw_score) / NULLIF(COUNT(global_row.raw_score), 0)
        FROM (
          SELECT global_new.raw_score
          FROM bitter_restaurant_combined global_new
          WHERE global_new.raw_score IS NOT NULL
          UNION ALL
          SELECT stored.raw_score
          FROM public.restaurant_bitter_scores stored
          WHERE scoped AND NOT (stored.city_key = ANY (cities))
        ) global_row
      )
    END AS prior_mean
  ) prior
  WHERE c.raw_score IS NOT NULL;

  DELETE FROM public.item_bitter_scores
  WHERE NOT scoped OR city_key = ANY (cities);

  INSERT INTO public.item_bitter_scores (
    restaurant_key, city_key, item_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, updated_at
  )
  WITH bitter_receipts AS (
    SELECT
      r.id,
      r.restaurant_name,
      COALESCE(r.location_city, '') AS city,
      COALESCE(r.restaurant_key, '') AS restaurant_key,
      COALESCE(r.city_key, '') AS city_key
    FROM public.receipts r
    WHERE r.total > 0
      AND NOT public.is_user_hidden(r.user_id)
      AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
  ),
  bitter_item_groups AS (
    SELECT
      br.restaurant_key,
      br.city_key,
      public.item_key(li.item_name) AS item_key,
      (
        SELECT x.restaurant_name
        FROM bitter_receipts x
        WHERE x.restaurant_key = br.restaurant_key
          AND x.city_key = br.city_key
        GROUP BY x.restaurant_name
        ORDER BY COUNT(*) DESC, x.restaurant_name
        LIMIT 1
      ) AS restaurant_name,
      (
        SELECT x.city
        FROM bitter_receipts x
        WHERE x.restaurant_key = br.restaurant_key
          AND x.city_key = br.city_key
        GROUP BY x.city
        ORDER BY COUNT(*) DESC, x.city
        LIMIT 1
      ) AS city,
      AVG(li.calories / li.price) AS avg_value,
      COUNT(*)::integer AS item_count,
      ARRAY_AGG(li.calories / li.price) AS value_samples
    FROM public.line_items li
    JOIN bitter_receipts br ON br.id = li.receipt_id
    WHERE li.price IS NOT NULL
      AND li.price > 0
      AND li.calories IS NOT NULL
      AND li.calories >= 0
      AND public.item_key(li.item_name) <> ''
    GROUP BY br.restaurant_key, br.city_key, public.item_key(li.item_name)
  ),
  bitter_item_raw AS (
    SELECT
      g.restaurant_key,
      g.city_key,
      g.item_key,
      g.restaurant_name,
      g.city,
      g.item_count,
      public.bitter_percentile(
        g.avg_value,
        ARRAY(
          SELECT peer.avg_value
          FROM bitter_item_groups peer
          WHERE peer.city_key = g.city_key
        )
      ) AS value_score,
      public.bitter_scale_rating(AVG(mr.taste)) AS taste_score,
      public.bitter_scale_rating(AVG(mr.quality)) AS quality_score,
      public.bitter_scale_rating(AVG(mr.portion)) AS portion_score,
      CASE
        WHEN COUNT(mr.would_order_again) = 0 THEN NULL
        ELSE (100.0 * COUNT(*) FILTER (WHERE mr.would_order_again IS TRUE)
          / COUNT(mr.would_order_again))
      END AS would_order_again_score,
      public.bitter_consistency(
        ARRAY(
          SELECT public.bitter_percentile(
            sample,
            ARRAY(
              SELECT (li.calories / li.price)
              FROM public.line_items li
              JOIN bitter_receipts city_sample ON city_sample.id = li.receipt_id
              WHERE city_sample.city_key = g.city_key
                AND li.price > 0
                AND li.calories IS NOT NULL
            )
          )
          FROM unnest(g.value_samples) AS sample
        ) || ARRAY(
          SELECT public.bitter_scale_rating(taste_row.taste)
          FROM public.meal_ratings taste_row
          WHERE taste_row.restaurant_key = g.restaurant_key
            AND taste_row.city_key = g.city_key
            AND taste_row.item_key = g.item_key
            AND taste_row.taste IS NOT NULL
            AND NOT public.is_user_hidden(taste_row.user_id)
        )
      ) AS consistency_score,
      GREATEST(g.item_count, COUNT(mr.id)::integer) AS sample_count
    FROM bitter_item_groups g
    LEFT JOIN public.meal_ratings mr
      ON mr.restaurant_key = g.restaurant_key
     AND mr.city_key = g.city_key
     AND mr.item_key = g.item_key
     AND NOT public.is_user_hidden(mr.user_id)
    GROUP BY
      g.restaurant_key, g.city_key, g.item_key, g.restaurant_name, g.city,
      g.item_count, g.avg_value, g.value_samples
  ),
  bitter_item_combined AS (
    SELECT
      raw.*,
      public.bitter_combine(
        raw.value_score, raw.taste_score, raw.quality_score,
        raw.portion_score, raw.would_order_again_score, raw.consistency_score
      ) AS raw_score
    FROM bitter_item_raw raw
  )
  SELECT
    c.restaurant_key,
    c.city_key,
    c.item_key,
    COALESCE(c.restaurant_name, ''),
    COALESCE(c.city, ''),
    ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1),
    c.raw_score,
    public.bitter_band(ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1)),
    public.bitter_confidence(c.sample_count),
    c.sample_count,
    CASE WHEN c.value_score IS NULL THEN NULL ELSE ROUND(c.value_score::numeric, 1) END,
    CASE WHEN c.taste_score IS NULL THEN NULL ELSE ROUND(c.taste_score::numeric, 1) END,
    CASE WHEN c.quality_score IS NULL THEN NULL ELSE ROUND(c.quality_score::numeric, 1) END,
    CASE WHEN c.portion_score IS NULL THEN NULL ELSE ROUND(c.portion_score::numeric, 1) END,
    CASE WHEN c.would_order_again_score IS NULL THEN NULL ELSE ROUND(c.would_order_again_score::numeric, 1) END,
    CASE WHEN c.consistency_score IS NULL THEN NULL ELSE ROUND(c.consistency_score::numeric, 1) END,
    prior.prior_mean,
    public.bitter_prior_weight(),
    now()
  FROM bitter_item_combined c
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN (
        SELECT COUNT(*) FROM bitter_item_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      ) >= sparse_min THEN (
        SELECT AVG(city_row.raw_score)
        FROM bitter_item_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      )
      ELSE (
        SELECT SUM(global_row.raw_score) / NULLIF(COUNT(global_row.raw_score), 0)
        FROM (
          SELECT global_new.raw_score
          FROM bitter_item_combined global_new
          WHERE global_new.raw_score IS NOT NULL
          UNION ALL
          SELECT stored.raw_score
          FROM public.item_bitter_scores stored
          WHERE scoped AND NOT (stored.city_key = ANY (cities))
        ) global_row
      )
    END AS prior_mean
  ) prior
  WHERE c.raw_score IS NOT NULL;

  IF scoped THEN
    UPDATE public.restaurant_bitter_scores s
    SET
      score = ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1),
      band = public.bitter_band(ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1)),
      prior_mean = g.prior_mean,
      updated_at = now()
    FROM (
      SELECT AVG(raw_score) AS prior_mean
      FROM public.restaurant_bitter_scores
    ) g
    WHERE NOT (s.city_key = ANY (cities))
      AND (
        SELECT COUNT(*)
        FROM public.restaurant_bitter_scores c
        WHERE c.city_key = s.city_key
      ) < sparse_min
      AND s.prior_mean IS DISTINCT FROM g.prior_mean;

    UPDATE public.item_bitter_scores s
    SET
      score = ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1),
      band = public.bitter_band(ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1)),
      prior_mean = g.prior_mean,
      updated_at = now()
    FROM (
      SELECT AVG(raw_score) AS prior_mean
      FROM public.item_bitter_scores
    ) g
    WHERE NOT (s.city_key = ANY (cities))
      AND (
        SELECT COUNT(*)
        FROM public.item_bitter_scores c
        WHERE c.city_key = s.city_key
      ) < sparse_min
      AND s.prior_mean IS DISTINCT FROM g.prior_mean;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores_compute(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores_compute(text[]) TO service_role;
REVOKE ALL ON FUNCTION public.lock_profile_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_profile_stats() TO service_role;
