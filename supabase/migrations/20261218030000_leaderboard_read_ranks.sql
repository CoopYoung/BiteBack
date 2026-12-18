/*
  Leaderboard rank is computed when the board is read.

  refresh_leaderboard_ranks used to rewrite leaderboard_rank for every user
  with scans. That ran on each receipt insert, update, and delete, and users
  is in the realtime publication, so every subscriber received one event per
  ranked user and refetched the top of the board.

  recalculate_user_stats now updates only the diner whose receipt changed.
  list_leaderboard returns rank, display name, city, score, and scan count.
  It does not return bio, dietary preferences, premium status, or other
  profile fields. Weekly rank uses scored receipts from the last 7 days
  (total > 0, created_at in the window). Drafts stay out. An edit of an
  older receipt changes the all-time score and keeps that receipt's
  created_at, so it does not enter the weekly window.

  Rank badges still need a rank. check_and_award_badges computes it for the
  diner on that receipt only, with the same ordering as the all-time board.
  The stored leaderboard_rank column is cleared so a stale value cannot be
  read by mistake.

  The users publication lists only id, and replica identity is the primary
  key. A receipt change still notifies leaderboard subscribers once, for
  that diner, without shipping the rest of the profile. Subscribers refetch
  through list_leaderboard.

  search_path keeps pg_temp last on every function replaced here.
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
    leaderboard_rank = NULL
  WHERE id = target_user_id;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION refresh_leaderboard_ranks()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Kept so older callers still resolve. Writing every rank is what fanned
  -- a realtime event out to every leaderboard subscriber.
  RETURN;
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

  SELECT total_scans, best_value_score
  INTO user_scans, user_best_score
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

CREATE OR REPLACE FUNCTION list_leaderboard(
  p_period TEXT,
  p_city TEXT,
  p_limit INT,
  p_offset INT
)
RETURNS TABLE (
  rank BIGINT,
  user_id UUID,
  display_name TEXT,
  city TEXT,
  best_score NUMERIC,
  total_scans INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_city TEXT := NULLIF(TRIM(COALESCE(p_city, '')), '');
BEGIN
  IF p_period IS DISTINCT FROM 'weekly' AND p_period IS DISTINCT FROM 'alltime' THEN
    RAISE EXCEPTION 'invalid period';
  END IF;

  IF p_period = 'weekly' THEN
    RETURN QUERY
    SELECT
      ranked.place,
      ranked.person_id,
      ranked.person_name,
      ranked.person_city,
      ranked.person_score,
      ranked.person_scans
    FROM (
      SELECT
        ROW_NUMBER() OVER (ORDER BY stats.person_score DESC, stats.person_id) AS place,
        stats.person_id,
        stats.person_name,
        stats.person_city,
        stats.person_score,
        stats.person_scans
      FROM (
        SELECT
          u.id AS person_id,
          COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS person_name,
          u.city AS person_city,
          MAX(r.calories_per_dollar) AS person_score,
          COUNT(*)::INT AS person_scans
        FROM receipts r
        JOIN users u ON u.id = r.user_id
        WHERE r.total > 0
          AND r.created_at >= now() - interval '7 days'
          AND (v_city IS NULL OR u.city = v_city)
        GROUP BY u.id, u.display_name, u.username, u.city
      ) stats
    ) ranked
    ORDER BY ranked.place
    LIMIT v_limit
    OFFSET v_offset;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ranked.place,
    ranked.person_id,
    ranked.person_name,
    ranked.person_city,
    ranked.person_score,
    ranked.person_scans
  FROM (
    SELECT
      ROW_NUMBER() OVER (ORDER BY u.best_value_score DESC, u.id) AS place,
      u.id AS person_id,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS person_name,
      u.city AS person_city,
      u.best_value_score AS person_score,
      u.total_scans AS person_scans
    FROM users u
    WHERE u.total_scans > 0
      AND (v_city IS NULL OR u.city = v_city)
  ) ranked
  ORDER BY ranked.place
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION list_leaderboard(TEXT, TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_leaderboard(TEXT, TEXT, INT, INT) TO anon, authenticated, service_role;

CREATE INDEX IF NOT EXISTS idx_receipts_scored_created
  ON receipts (created_at, user_id)
  WHERE total > 0;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;

  -- Drop first. Adding a column list to a table that is already published
  -- is ignored, and replica identity FULL cannot pair with a short list.
  ALTER PUBLICATION supabase_realtime DROP TABLE public.users;
  ALTER TABLE public.users REPLICA IDENTITY DEFAULT;
  ALTER PUBLICATION supabase_realtime ADD TABLE public.users (id);
END $$;
