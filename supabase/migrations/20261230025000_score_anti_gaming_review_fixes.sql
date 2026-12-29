/*
  Review fixes for Bitter Scale anti-gaming.

  1. Weekly caps follow the restaurant a rating or review ends up at.
     Meal ratings take their restaurant from the receipt, and receipts and
     reviews can be renamed. The weekly check now counts the larger of the
     recorded writes for that restaurant and the diner's current rows there
     from the last 7 days. Renaming a receipt or review into a restaurant
     that is already at the weekly cap is rejected.
  2. Burst detection counts distinct new-account diners with a meal rating,
     not rating rows. One diner rating several meals, or adding item
     ratings, no longer flags a burst. Ratings a moderator already cleared
     or confirmed are not counted or flagged again, so a cleared burst
     stays cleared when another new diner rates the same restaurant.
  3. The daily window uses an explicit UTC day boundary.
*/

CREATE OR REPLACE FUNCTION public.score_write_week_usage(
  p_user_id uuid,
  p_kind text,
  p_place text,
  p_ignore_receipt uuid DEFAULT NULL,
  p_ignore_review uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT GREATEST(
    (
      SELECT COUNT(*)::integer
      FROM public.score_write_events e
      WHERE e.user_id = p_user_id
        AND e.kind = p_kind
        AND e.restaurant_key = p_place
        AND e.created_at > now() - interval '7 days'
    ),
    CASE p_kind
      WHEN 'rating' THEN (
        SELECT COUNT(*)::integer
        FROM public.meal_ratings mr
        WHERE mr.user_id = p_user_id
          AND mr.restaurant_key = p_place
          AND mr.created_at > now() - interval '7 days'
          AND (p_ignore_receipt IS NULL OR mr.receipt_id <> p_ignore_receipt)
      )
      WHEN 'review' THEN (
        SELECT COUNT(*)::integer
        FROM public.restaurant_reviews rv
        WHERE rv.user_id = p_user_id
          AND rv.restaurant_key = p_place
          AND rv.created_at > now() - interval '7 days'
          AND (p_ignore_review IS NULL OR rv.id <> p_ignore_review)
      )
      ELSE 0
    END
  );
$$;

REVOKE ALL ON FUNCTION public.score_write_week_usage(uuid, text, text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.score_write_week_usage(uuid, text, text, uuid, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_score_write_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor UUID;
  write_kind TEXT;
  place TEXT;
  daily_cap INT;
  weekly_cap INT;
  daily_count INT;
  weekly_count INT;
  daily_message TEXT;
  weekly_message TEXT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'meal_ratings' THEN
    actor := NEW.user_id;
    write_kind := 'rating';
    place := COALESCE(NEW.restaurant_key, '');
    daily_cap := 30;
    weekly_cap := 8;
    daily_message := 'You''ve reached today''s rating limit. Try again tomorrow.';
    weekly_message := 'You''ve rated this restaurant enough this week.';
  ELSIF TG_TABLE_NAME = 'restaurant_reviews' THEN
    actor := NEW.user_id;
    write_kind := 'review';
    place := COALESCE(NEW.restaurant_key, public.restaurant_key(NEW.restaurant_name), '');
    daily_cap := 10;
    weekly_cap := 2;
    daily_message := 'You''ve reached today''s review limit. Try again tomorrow.';
    weekly_message := 'You''ve reviewed this restaurant enough this week.';
    -- An upsert of the diner's existing review becomes an update.
    IF EXISTS (
      SELECT 1
      FROM public.restaurant_reviews existing
      WHERE existing.user_id = actor
        AND existing.restaurant_key = place
    ) THEN
      RETURN NEW;
    END IF;
  ELSIF TG_TABLE_NAME = 'posts' THEN
    IF NEW.verdict IS NULL THEN
      RETURN NEW;
    END IF;
    actor := NEW.user_id;
    write_kind := 'verdict';
    place := COALESCE(NEW.restaurant_key, '');
    daily_cap := 20;
    weekly_cap := 3;
    daily_message := 'You''ve reached today''s Go/Avoid limit. Try again tomorrow.';
    weekly_message := 'You''ve posted enough Go/Avoid verdicts for this restaurant this week.';
  ELSE
    RETURN NEW;
  END IF;

  IF actor IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(actor::text),
    pg_catalog.hashtext('score-' || write_kind)
  );

  DELETE FROM public.score_write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at <= now() - interval '7 days';

  SELECT COUNT(*) INTO daily_count
  FROM public.score_write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at >= (date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC');

  IF daily_count >= daily_cap THEN
    RAISE EXCEPTION '%', daily_message;
  END IF;

  weekly_count := public.score_write_week_usage(actor, write_kind, place);

  IF weekly_count >= weekly_cap THEN
    RAISE EXCEPTION '%', weekly_message;
  END IF;

  INSERT INTO public.score_write_events (user_id, kind, restaurant_key)
  VALUES (actor, write_kind, place);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_score_write_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_score_write_limit() TO service_role;

-- Renaming a receipt moves its ratings to another restaurant. Reject the
-- move when the destination is already at the weekly rating cap.
CREATE OR REPLACE FUNCTION public.enforce_score_receipt_move_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  old_place TEXT := COALESCE(public.restaurant_key(OLD.restaurant_name), '');
  -- Stored generated columns are not computed yet in BEFORE triggers.
  new_place TEXT := COALESCE(public.restaurant_key(NEW.restaurant_name), '');
  moving INT;
  usage INT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF new_place = old_place THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO moving
  FROM public.meal_ratings mr
  WHERE mr.receipt_id = NEW.id
    AND mr.user_id = NEW.user_id
    AND mr.created_at > now() - interval '7 days';

  IF moving = 0 THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(NEW.user_id::text),
    pg_catalog.hashtext('score-rating')
  );

  usage := public.score_write_week_usage(NEW.user_id, 'rating', new_place, NEW.id);

  IF usage + moving > 8 THEN
    RAISE EXCEPTION 'You''ve rated this restaurant enough this week.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_score_receipt_move_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_score_receipt_move_limit() TO service_role;

DROP TRIGGER IF EXISTS score_limit_receipt_move ON public.receipts;
CREATE TRIGGER score_limit_receipt_move
  BEFORE UPDATE OF restaurant_name ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_score_receipt_move_limit();

-- Renaming a review moves it to another restaurant.
CREATE OR REPLACE FUNCTION public.enforce_score_review_move_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  usage INT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;
  IF COALESCE(NEW.restaurant_key, '') = COALESCE(OLD.restaurant_key, '') THEN
    RETURN NEW;
  END IF;
  IF OLD.created_at <= now() - interval '7 days' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(NEW.user_id::text),
    pg_catalog.hashtext('score-review')
  );

  usage := public.score_write_week_usage(NEW.user_id, 'review', COALESCE(NEW.restaurant_key, ''), NULL, NEW.id);

  IF usage + 1 > 2 THEN
    RAISE EXCEPTION 'You''ve reviewed this restaurant enough this week.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_score_review_move_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_score_review_move_limit() TO service_role;

DROP TRIGGER IF EXISTS score_limit_review_move ON public.restaurant_reviews;
CREATE TRIGGER score_limit_review_move
  BEFORE UPDATE OF restaurant_name ON public.restaurant_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_score_review_move_limit();

CREATE OR REPLACE FUNCTION public.detect_score_rating_burst()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  burst_count integer;
  flagged_rows integer;
  flag_id uuid;
  place_name text;
  place_city text;
BEGIN
  IF NEW.restaurant_key IS NULL OR NEW.restaurant_key = '' THEN
    RETURN NEW;
  END IF;

  -- Item ratings belong to a meal rating and do not start detection.
  IF NEW.item_key IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF public.bitter_account_factor(NEW.user_id) >= 1 THEN
    RETURN NEW;
  END IF;

  -- Distinct diners, meal ratings only. Ratings already reviewed by a
  -- moderator (cleared or confirmed) are left out.
  SELECT COUNT(DISTINCT mr.user_id) INTO burst_count
  FROM public.meal_ratings mr
  WHERE mr.restaurant_key = NEW.restaurant_key
    AND mr.city_key = NEW.city_key
    AND mr.item_key IS NULL
    AND mr.created_at > now() - interval '2 hours'
    AND public.bitter_account_factor(mr.user_id) < 1
    AND NOT EXISTS (
      SELECT 1
      FROM public.score_abuse_flags f
      WHERE f.id = mr.score_flag_id
        AND f.status IN ('cleared', 'confirmed')
    );

  IF burst_count < 6 THEN
    RETURN NEW;
  END IF;

  SELECT f.id INTO flag_id
  FROM public.score_abuse_flags f
  WHERE f.restaurant_key = NEW.restaurant_key
    AND f.city_key = NEW.city_key
    AND f.status = 'pending'
  LIMIT 1;

  SELECT COALESCE(NULLIF(r.restaurant_name, ''), NEW.restaurant_key),
         COALESCE(r.location_city, '')
    INTO place_name, place_city
  FROM public.receipts r
  WHERE r.id = NEW.receipt_id;

  SELECT COUNT(*) INTO flagged_rows
  FROM public.meal_ratings mr
  WHERE mr.restaurant_key = NEW.restaurant_key
    AND mr.city_key = NEW.city_key
    AND mr.created_at > now() - interval '2 hours'
    AND public.bitter_account_factor(mr.user_id) < 1
    AND NOT EXISTS (
      SELECT 1
      FROM public.score_abuse_flags f
      WHERE f.id = mr.score_flag_id
        AND f.status IN ('cleared', 'confirmed')
    );

  IF flag_id IS NULL THEN
    INSERT INTO public.score_abuse_flags (
      restaurant_key, city_key, restaurant_name, city, rating_count, window_started_at
    ) VALUES (
      NEW.restaurant_key,
      NEW.city_key,
      COALESCE(place_name, NEW.restaurant_key),
      COALESCE(place_city, ''),
      flagged_rows,
      now() - interval '2 hours'
    )
    RETURNING id INTO flag_id;

    PERFORM public.record_moderation_action(
      NULL,
      'score_flag',
      'score_flag',
      flag_id,
      'Rating burst from new accounts'
    );
  ELSE
    UPDATE public.score_abuse_flags
    SET rating_count = flagged_rows
    WHERE id = flag_id;
  END IF;

  PERFORM set_config('app.score_flag_write', 'on', true);
  UPDATE public.meal_ratings mr
  SET
    score_excluded = true,
    score_flag_id = flag_id
  WHERE mr.restaurant_key = NEW.restaurant_key
    AND mr.city_key = NEW.city_key
    AND mr.created_at > now() - interval '2 hours'
    AND public.bitter_account_factor(mr.user_id) < 1
    AND NOT mr.score_excluded
    AND NOT EXISTS (
      SELECT 1
      FROM public.score_abuse_flags f
      WHERE f.id = mr.score_flag_id
        AND f.status IN ('cleared', 'confirmed')
    );
  PERFORM set_config('app.score_flag_write', 'off', true);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.detect_score_rating_burst() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.detect_score_rating_burst() TO service_role;
