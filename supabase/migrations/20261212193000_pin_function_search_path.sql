/*
  Pin search_path on every function in public (Supabase linter 0011).

  search_path = public still searches pg_temp first for relations, so a
  temporary table can shadow a public one inside SECURITY DEFINER functions.
  Setting search_path = public, pg_temp puts pg_temp last. Bodies are not
  rewritten. Extension-owned functions are left alone.

  recalculate_user_stats still derives total_scans as the count of that
  user's receipts with total > 0. The only body change is a transaction
  advisory lock on the user id before that recount, so two saves of the
  same user cannot both write a stale count. Saving one receipt again
  does not increment the count. A new scored receipt increments it by one.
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

  -- Serialize this user's stats. The lock is per user id, so a second
  -- save waits until the first recount has committed.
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
    best_value_score = best_score
  WHERE id = target_user_id;

  PERFORM refresh_leaderboard_ranks();

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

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
      AND p.prokind = 'f'
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', fn);
  END LOOP;
END $$;
