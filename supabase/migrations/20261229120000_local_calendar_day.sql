/*
  Bucket diner-facing days by the diner's local calendar, not UTC.

  users.time_zone stores an IANA name from the device. It is nullable so
  existing rows keep UTC until the app writes a zone. A trigger rejects
  any value that is not in pg_timezone_names. The column stays off the
  public SELECT grant. The owner still loads it through get_own_profile().

  Duplicate matching, the consecutive-day badge, and any other server
  bucket that meant "the diner's day" use
  created_at AT TIME ZONE COALESCE(time_zone, 'UTC').
  receipt_date still wins when the diner set it.

  Global windows stay UTC / rolling:
  - list_leaderboard weekly: last 7 days from now(), shared by every diner
  - item_price_history week_start: crowd Monday from created_at
  - priceHistorySince: rolling 26-week crowd lookup
*/

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS time_zone text;

CREATE OR REPLACE FUNCTION public.validate_user_time_zone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.time_zone IS NULL THEN
    RETURN NEW;
  END IF;

  NEW.time_zone := BTRIM(NEW.time_zone);
  IF NEW.time_zone = '' THEN
    RAISE EXCEPTION 'invalid time zone';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_timezone_names
    WHERE name = NEW.time_zone
  ) THEN
    RAISE EXCEPTION 'invalid time zone';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_user_time_zone ON public.users;
CREATE TRIGGER validate_user_time_zone
  BEFORE INSERT OR UPDATE OF time_zone ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_user_time_zone();

REVOKE ALL ON FUNCTION public.validate_user_time_zone() FROM PUBLIC;

-- Keep the public column list unchanged. time_zone is private.
REVOKE SELECT ON TABLE public.users FROM anon, authenticated;

GRANT SELECT (
  id,
  username,
  display_name,
  avatar_url,
  city,
  total_scans,
  best_value_score,
  leaderboard_rank,
  created_at,
  updated_at,
  hidden_at
) ON TABLE public.users TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.own_time_zone()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT NULLIF(BTRIM(time_zone), '')
      FROM public.users
      WHERE id = auth.uid()
    ),
    'UTC'
  );
$$;

REVOKE ALL ON FUNCTION public.own_time_zone() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.own_time_zone() TO authenticated;

CREATE OR REPLACE FUNCTION public.find_possible_duplicate_receipts(
  p_restaurant text,
  p_city text,
  p_total numeric,
  p_day date,
  p_image_hash text,
  p_exclude_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  created_at timestamptz,
  total numeric,
  restaurant_name text,
  matched_rule text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH candidates AS (
    SELECT
      r.id,
      r.created_at,
      r.total,
      r.restaurant_name,
      (
        p_day IS NOT NULL
        AND p_total IS NOT NULL
        AND p_total > 0
        AND public.restaurant_key(p_restaurant) <> ''
        AND r.restaurant_key = public.restaurant_key(p_restaurant)
        AND r.city_key = public.city_key(p_city)
        AND r.total = p_total
        AND COALESCE(
          r.receipt_date,
          (r.created_at AT TIME ZONE public.own_time_zone())::date
        ) = p_day
      ) AS matched_details,
      (
        NULLIF(BTRIM(COALESCE(p_image_hash, '')), '') IS NOT NULL
        AND r.image_hash IS NOT NULL
        AND r.image_hash = LOWER(BTRIM(p_image_hash))
      ) AS matched_photo
    FROM public.receipts r
    WHERE r.user_id = auth.uid()
      AND r.total > 0
      AND (p_exclude_id IS NULL OR r.id <> p_exclude_id)
  )
  SELECT
    c.id,
    c.created_at,
    c.total,
    c.restaurant_name,
    CASE
      WHEN c.matched_details AND c.matched_photo THEN 'both'
      WHEN c.matched_photo THEN 'photo'
      ELSE 'details'
    END AS matched_rule
  FROM candidates c
  WHERE c.matched_details OR c.matched_photo
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT 5;
$$;

REVOKE ALL ON FUNCTION public.find_possible_duplicate_receipts(text, text, numeric, date, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_possible_duplicate_receipts(text, text, numeric, date, text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_and_award_badges()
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
  diner_zone TEXT;
BEGIN
  target_user_id := COALESCE(NEW.user_id, OLD.user_id);

  SELECT total_scans, best_value_score, COALESCE(NULLIF(BTRIM(time_zone), ''), 'UTC')
  INTO user_scans, user_best_score, diner_zone
  FROM users
  WHERE id = target_user_id;

  user_rank := NULL;
  IF COALESCE(user_scans, 0) > 0 THEN
    -- Same order as list_leaderboard all-time: score descending, then id.
    SELECT 1 + COUNT(*)::INT
    INTO user_rank
    FROM users
    WHERE total_scans > 0
      AND (
        COALESCE(best_value_score, 0) > COALESCE(user_best_score, 0)
        OR (
          COALESCE(best_value_score, 0) = COALESCE(user_best_score, 0)
          AND id < target_user_id
        )
      );
  END IF;

  SELECT COUNT(*) INTO user_shares
  FROM posts
  WHERE user_id = target_user_id;

  WITH days AS (
    SELECT DISTINCT (created_at AT TIME ZONE COALESCE(diner_zone, 'UTC'))::date AS scan_day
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
