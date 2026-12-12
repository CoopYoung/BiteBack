/*
  Close schema gaps that block shipped client behavior.

  1. users.city — profile edit and city leaderboards already write/filter this
     column, but it was never added in a committed migration.
  2. Authenticated reads — leaderboard and community posts selected every row,
     while SELECT policies only allowed a user to read their own row. Anon
     could already read everything, so logged-in users were the ones blocked.
  3. item_medians upsert — ON CONFLICT (item_name, restaurant_name, city) did
     not match the expression unique index, and NULL city/restaurant values
     never collided. Normalize blanks and index the real conflict columns.
  4. Badge awards — stats ran after the badge check (trigger name order), so
     the first scan could not earn First Bite. Rank, streak, and share
     requirements were stored on badges but never evaluated. Share badges
     also never rechecked after a post insert.
  5. Mutable search_path on trigger functions (Supabase linter 0011).
  6. delete_own_account() — GDPR/CCPA deletion of the caller's rows.
*/

-- 1. City on users -------------------------------------------------------

ALTER TABLE users ADD COLUMN IF NOT EXISTS city TEXT;

CREATE INDEX IF NOT EXISTS idx_users_city ON users (city);

-- 2. Authenticated reads for leaderboard and posts ----------------------

CREATE POLICY "Authenticated users can read public profiles"
  ON users FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can read posts"
  ON posts FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Users can delete own posts"
  ON posts FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- 3. Item median upsert key ----------------------------------------------

DELETE FROM item_medians a
USING item_medians b
WHERE a.id > b.id
  AND LOWER(TRIM(a.item_name)) = LOWER(TRIM(b.item_name))
  AND COALESCE(a.restaurant_name, '') = COALESCE(b.restaurant_name, '')
  AND COALESCE(a.city, '') = COALESCE(b.city, '');

UPDATE item_medians
SET
  item_name = LOWER(TRIM(item_name)),
  restaurant_name = COALESCE(restaurant_name, ''),
  city = COALESCE(city, '');

DROP INDEX IF EXISTS idx_item_medians_unique;

CREATE UNIQUE INDEX idx_item_medians_unique
  ON item_medians (item_name, restaurant_name, city);

-- 4. Functions ------------------------------------------------------------

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION refresh_leaderboard_ranks()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  WITH ranked AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY best_value_score DESC) AS rank
    FROM users
    WHERE total_scans > 0
  )
  UPDATE users u
  SET leaderboard_rank = r.rank
  FROM ranked r
  WHERE u.id = r.id;
END;
$$;

CREATE OR REPLACE FUNCTION recalculate_user_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  SELECT
    COUNT(*),
    COALESCE(MAX(calories_per_dollar), 0)
  INTO scan_count, best_score
  FROM receipts
  WHERE user_id = target_user_id
    AND total > 0;

  UPDATE users
  SET
    total_scans = scan_count,
    best_value_score = best_score
  WHERE id = target_user_id;

  PERFORM refresh_leaderboard_ranks();

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION check_and_award_badges()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_user_id UUID;
  badge_rec RECORD;
  user_scans INT;
  user_best_score DECIMAL;
  user_shares INT;
  user_rank INT;
  longest_streak INT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  target_user_id := NEW.user_id;

  SELECT total_scans, best_value_score, leaderboard_rank
  INTO user_scans, user_best_score, user_rank
  FROM users
  WHERE id = target_user_id;

  SELECT COUNT(*) INTO user_shares
  FROM posts
  WHERE user_id = target_user_id;

  WITH days AS (
    SELECT DISTINCT (created_at AT TIME ZONE 'UTC')::date AS scan_day
    FROM receipts
    WHERE user_id = target_user_id
      AND total > 0
  ),
  grouped AS (
    SELECT
      scan_day,
      scan_day - (ROW_NUMBER() OVER (ORDER BY scan_day))::int AS streak_group
    FROM days
  )
  SELECT COALESCE(MAX(day_count), 0)
  INTO longest_streak
  FROM (
    SELECT COUNT(*) AS day_count
    FROM grouped
    GROUP BY streak_group
  ) streaks;

  FOR badge_rec IN SELECT * FROM badges LOOP
    IF EXISTS (
      SELECT 1 FROM user_badges
      WHERE user_id = target_user_id AND badge_id = badge_rec.id
    ) THEN
      CONTINUE;
    END IF;

    IF (badge_rec.requirement_type = 'scans' AND user_scans >= badge_rec.requirement_value)
    OR (badge_rec.requirement_type = 'value_score' AND user_best_score >= badge_rec.requirement_value)
    OR (badge_rec.requirement_type = 'shares' AND user_shares >= badge_rec.requirement_value)
    OR (
      badge_rec.requirement_type = 'rank'
      AND user_rank IS NOT NULL
      AND user_rank > 0
      AND user_rank <= badge_rec.requirement_value
    )
    OR (
      badge_rec.requirement_type = 'consecutive_days'
      AND longest_streak >= badge_rec.requirement_value
    )
    THEN
      INSERT INTO user_badges (user_id, badge_id)
      VALUES (target_user_id, badge_rec.id)
      ON CONFLICT (user_id, badge_id) DO NOTHING;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION update_item_medians()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  receipt_restaurant TEXT;
  receipt_city TEXT;
  item_key TEXT;
BEGIN
  SELECT restaurant_name, location_city
  INTO receipt_restaurant, receipt_city
  FROM receipts
  WHERE id = NEW.receipt_id;

  item_key := LOWER(TRIM(NEW.item_name));
  receipt_restaurant := COALESCE(receipt_restaurant, '');
  receipt_city := COALESCE(receipt_city, '');

  INSERT INTO item_medians (
    item_name,
    restaurant_name,
    city,
    median_price,
    average_price,
    median_calories,
    sample_count
  )
  VALUES (
    item_key,
    receipt_restaurant,
    receipt_city,
    NEW.price,
    NEW.price,
    COALESCE(NEW.calories, 0),
    1
  )
  ON CONFLICT (item_name, restaurant_name, city)
  DO UPDATE SET
    average_price = (item_medians.average_price * item_medians.sample_count + NEW.price)
      / (item_medians.sample_count + 1),
    median_price = (item_medians.average_price * item_medians.sample_count + NEW.price)
      / (item_medians.sample_count + 1),
    median_calories = CASE
      WHEN NEW.calories IS NOT NULL
      THEN (
        (item_medians.median_calories * item_medians.sample_count + NEW.calories)
        / (item_medians.sample_count + 1)
      )::INT
      ELSE item_medians.median_calories
    END,
    sample_count = item_medians.sample_count + 1,
    last_updated = now();

  RETURN NEW;
END;
$$;

-- Stats must run before badge checks. Same-event triggers fire by name.
DROP TRIGGER IF EXISTS check_badges_on_receipt ON receipts;
DROP TRIGGER IF EXISTS recalculate_stats_on_receipt_change ON receipts;

CREATE TRIGGER receipt_after_a_stats
  AFTER INSERT OR UPDATE OR DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION recalculate_user_stats();

CREATE TRIGGER receipt_after_b_badges
  AFTER INSERT OR UPDATE ON receipts
  FOR EACH ROW EXECUTE FUNCTION check_and_award_badges();

DROP TRIGGER IF EXISTS check_badges_on_post ON posts;

CREATE TRIGGER check_badges_on_post
  AFTER INSERT ON posts
  FOR EACH ROW EXECUTE FUNCTION check_and_award_badges();

-- 5. Account deletion ----------------------------------------------------

CREATE OR REPLACE FUNCTION delete_own_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  BEGIN
    DELETE FROM storage.objects
    WHERE bucket_id = 'receipt-images'
      AND (storage.foldername(name))[1] = uid::text;
  EXCEPTION WHEN OTHERS THEN
    -- Account deletion still proceeds when storage is unavailable.
    NULL;
  END;

  -- receipts cascade to line_items, item_tags, and posts.
  -- users cascade to receipts, posts, and user_badges.
  DELETE FROM users WHERE id = uid;
  DELETE FROM auth.users WHERE id = uid;
END;
$$;

REVOKE ALL ON FUNCTION delete_own_account() FROM PUBLIC;
REVOKE ALL ON FUNCTION delete_own_account() FROM anon;
GRANT EXECUTE ON FUNCTION delete_own_account() TO authenticated;
