/*
  Saved receipts can be edited and deleted. Item medians and weekly price
  history were insert-only, so a price change, a removed item, or a deleted
  receipt left the old sample in the public totals.

  These functions rebuild the affected crowd row from line items on receipts
  with total > 0. A receipt delete removes its line items first, while the
  receipt row is still visible, so the rebuild sees the right restaurant.

  Badges are awarded and revoked from the same stats. A user with no scored
  receipts has no leaderboard rank. search_path keeps pg_temp last.
*/

CREATE OR REPLACE FUNCTION recalculate_user_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(target_user_id::text));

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
    best_value_score = best_score,
    leaderboard_rank = CASE WHEN scan_count = 0 THEN NULL ELSE leaderboard_rank END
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
SET search_path = public, pg_temp
AS $$
DECLARE
  target_user_id UUID;
  badge_rec RECORD;
  user_scans INT;
  user_best_score DECIMAL;
  user_shares INT;
  user_rank INT;
  longest_streak INT;
  qualified BOOLEAN;
BEGIN
  target_user_id := COALESCE(NEW.user_id, OLD.user_id);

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
    qualified :=
      (badge_rec.requirement_type = 'scans' AND COALESCE(user_scans, 0) >= badge_rec.requirement_value)
      OR (badge_rec.requirement_type = 'value_score' AND COALESCE(user_best_score, 0) >= badge_rec.requirement_value)
      OR (badge_rec.requirement_type = 'shares' AND COALESCE(user_shares, 0) >= badge_rec.requirement_value)
      OR (
        badge_rec.requirement_type = 'rank'
        AND user_rank IS NOT NULL
        AND user_rank > 0
        AND user_rank <= badge_rec.requirement_value
      )
      OR (
        badge_rec.requirement_type = 'consecutive_days'
        AND COALESCE(longest_streak, 0) >= badge_rec.requirement_value
      );

    IF qualified THEN
      INSERT INTO user_badges (user_id, badge_id)
      VALUES (target_user_id, badge_rec.id)
      ON CONFLICT (user_id, badge_id) DO NOTHING;
    ELSE
      DELETE FROM user_badges
      WHERE user_id = target_user_id AND badge_id = badge_rec.id;
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS receipt_after_b_badges ON receipts;

CREATE TRIGGER receipt_after_b_badges
  AFTER INSERT OR UPDATE OR DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION check_and_award_badges();

CREATE OR REPLACE FUNCTION refresh_item_crowd(
  p_item TEXT,
  p_median_restaurant TEXT,
  p_median_city TEXT,
  p_history_restaurant TEXT,
  p_history_city TEXT,
  p_week DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_item IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM item_medians
  WHERE item_name = p_item
    AND restaurant_name IS NOT DISTINCT FROM p_median_restaurant
    AND city IS NOT DISTINCT FROM p_median_city;

  INSERT INTO item_medians (
    item_name,
    restaurant_name,
    city,
    median_price,
    average_price,
    median_calories,
    sample_count
  )
  SELECT
    LOWER(TRIM(li.item_name)),
    COALESCE(r.restaurant_name, ''),
    COALESCE(r.location_city, ''),
    ROUND(AVG(li.price), 2),
    ROUND(AVG(li.price), 2),
    COALESCE(ROUND(AVG(li.calories))::INT, 0),
    COUNT(*)::INT
  FROM line_items li
  JOIN receipts r ON r.id = li.receipt_id
  WHERE LOWER(TRIM(li.item_name)) = p_item
    AND COALESCE(r.restaurant_name, '') = p_median_restaurant
    AND COALESCE(r.location_city, '') IS NOT DISTINCT FROM p_median_city
    AND r.total > 0
  GROUP BY 1, 2, 3;

  IF p_item = '' OR p_week IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM item_price_history
  WHERE item_name = p_item
    AND restaurant_name = p_history_restaurant
    AND city = p_history_city
    AND week_start = p_week;

  INSERT INTO item_price_history (
    item_name,
    restaurant_name,
    city,
    week_start,
    average_price,
    sample_count
  )
  SELECT
    LOWER(TRIM(li.item_name)),
    COALESCE(NULLIF(TRIM(r.restaurant_name), ''), ''),
    COALESCE(NULLIF(TRIM(r.location_city), ''), ''),
    date_trunc('week', COALESCE(r.created_at, now()))::date,
    ROUND(AVG(li.price), 2),
    COUNT(*)::INT
  FROM line_items li
  JOIN receipts r ON r.id = li.receipt_id
  WHERE LOWER(TRIM(li.item_name)) = p_item
    AND COALESCE(NULLIF(TRIM(r.restaurant_name), ''), '') = p_history_restaurant
    AND COALESCE(NULLIF(TRIM(r.location_city), ''), '') = p_history_city
    AND date_trunc('week', COALESCE(r.created_at, now()))::date = p_week
    AND r.total > 0
    AND li.price IS NOT NULL
  GROUP BY 1, 2, 3, 4;
END;
$$;

CREATE OR REPLACE FUNCTION sync_line_item_crowd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_id UUID;
  item_name TEXT;
  median_restaurant TEXT;
  median_city TEXT;
  history_restaurant TEXT;
  history_city TEXT;
  bucket DATE;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    receipt_id := OLD.receipt_id;
    item_name := LOWER(TRIM(COALESCE(OLD.item_name, '')));
    SELECT
      COALESCE(r.restaurant_name, ''),
      COALESCE(r.location_city, ''),
      COALESCE(NULLIF(TRIM(r.restaurant_name), ''), ''),
      COALESCE(NULLIF(TRIM(r.location_city), ''), ''),
      date_trunc('week', COALESCE(r.created_at, now()))::date
    INTO median_restaurant, median_city, history_restaurant, history_city, bucket
    FROM receipts r
    WHERE r.id = receipt_id;

    IF FOUND THEN
      PERFORM refresh_item_crowd(
        item_name,
        median_restaurant,
        median_city,
        history_restaurant,
        history_city,
        bucket
      );
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    receipt_id := NEW.receipt_id;
    item_name := LOWER(TRIM(COALESCE(NEW.item_name, '')));
    SELECT
      COALESCE(r.restaurant_name, ''),
      COALESCE(r.location_city, ''),
      COALESCE(NULLIF(TRIM(r.restaurant_name), ''), ''),
      COALESCE(NULLIF(TRIM(r.location_city), ''), ''),
      date_trunc('week', COALESCE(r.created_at, now()))::date
    INTO median_restaurant, median_city, history_restaurant, history_city, bucket
    FROM receipts r
    WHERE r.id = receipt_id;

    IF FOUND THEN
      PERFORM refresh_item_crowd(
        item_name,
        median_restaurant,
        median_city,
        history_restaurant,
        history_city,
        bucket
      );
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS update_medians_on_line_item ON line_items;
DROP TRIGGER IF EXISTS record_price_history_on_line_item ON line_items;
DROP TRIGGER IF EXISTS sync_crowd_on_line_item ON line_items;

CREATE TRIGGER sync_crowd_on_line_item
  AFTER INSERT OR UPDATE OR DELETE ON line_items
  FOR EACH ROW EXECUTE FUNCTION sync_line_item_crowd();

CREATE OR REPLACE FUNCTION sync_receipt_crowd()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  item_name TEXT;
BEGIN
  IF COALESCE(OLD.restaurant_name, '') IS NOT DISTINCT FROM COALESCE(NEW.restaurant_name, '')
    AND COALESCE(OLD.location_city, '') IS NOT DISTINCT FROM COALESCE(NEW.location_city, '')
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
      COALESCE(OLD.restaurant_name, ''),
      COALESCE(OLD.location_city, ''),
      COALESCE(NULLIF(TRIM(OLD.restaurant_name), ''), ''),
      COALESCE(NULLIF(TRIM(OLD.location_city), ''), ''),
      date_trunc('week', COALESCE(OLD.created_at, now()))::date
    );
    PERFORM refresh_item_crowd(
      item_name,
      COALESCE(NEW.restaurant_name, ''),
      COALESCE(NEW.location_city, ''),
      COALESCE(NULLIF(TRIM(NEW.restaurant_name), ''), ''),
      COALESCE(NULLIF(TRIM(NEW.location_city), ''), ''),
      date_trunc('week', COALESCE(NEW.created_at, now()))::date
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_crowd_on_receipt ON receipts;

CREATE TRIGGER sync_crowd_on_receipt
  AFTER UPDATE ON receipts
  FOR EACH ROW EXECUTE FUNCTION sync_receipt_crowd();

CREATE OR REPLACE FUNCTION delete_receipt_children()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Remove children while this row is still visible so crowd rebuilds and
  -- the badge check see the right restaurant and share count.
  DELETE FROM line_items WHERE receipt_id = OLD.id;
  DELETE FROM posts WHERE receipt_id = OLD.id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS receipt_before_delete_children ON receipts;

CREATE TRIGGER receipt_before_delete_children
  BEFORE DELETE ON receipts
  FOR EACH ROW EXECUTE FUNCTION delete_receipt_children();

CREATE OR REPLACE FUNCTION replace_receipt_line_items(
  p_receipt_id UUID,
  p_items JSONB
)
RETURNS SETOF line_items
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM receipts
    WHERE id = p_receipt_id
      AND user_id = auth.uid()
      AND total > 0
  ) THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  DELETE FROM line_items WHERE receipt_id = p_receipt_id;

  RETURN QUERY
  INSERT INTO line_items (
    receipt_id,
    item_name,
    price,
    quantity,
    calories,
    protein_g,
    carbs_g,
    fat_g,
    matched_confidence
  )
  SELECT
    p_receipt_id,
    TRIM(item.item_name),
    item.price,
    COALESCE(item.quantity, 1),
    item.calories,
    item.protein_g,
    item.carbs_g,
    item.fat_g,
    item.matched_confidence
  FROM jsonb_to_recordset(COALESCE(p_items, '[]'::jsonb)) AS item(
    item_name TEXT,
    price NUMERIC,
    quantity INT,
    calories INT,
    protein_g NUMERIC,
    carbs_g NUMERIC,
    fat_g NUMERIC,
    matched_confidence NUMERIC
  )
  WHERE TRIM(COALESCE(item.item_name, '')) <> ''
    AND item.price IS NOT NULL
    AND item.price > 0
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION replace_receipt_line_items(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION replace_receipt_line_items(UUID, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION refresh_item_crowd(TEXT, TEXT, TEXT, TEXT, TEXT, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION sync_line_item_crowd() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION sync_receipt_crowd() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION delete_receipt_children() FROM PUBLIC, anon, authenticated;
