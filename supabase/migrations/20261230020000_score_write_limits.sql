/*
  Daily and per-restaurant weekly caps for meal ratings, restaurant
  reviews, and Go/Avoid verdicts. Existing hourly caps stay in place.

  Caps:
  - ratings: 30 per diner per UTC day, 8 per diner per restaurant per 7 days
  - reviews: 10 per diner per UTC day, 2 per diner per restaurant per 7 days
  - verdicts: 20 per diner per UTC day, 3 per diner per restaurant per 7 days

  A rejected write raises a diner-facing error and inserts nothing.
  Review upserts that update an existing row do not count again.
  Clients cannot read the event table. The service role is not capped.
*/

CREATE TABLE IF NOT EXISTS public.score_write_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('rating', 'review', 'verdict')),
  restaurant_key TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS score_write_events_user_kind_created_idx
  ON public.score_write_events (user_id, kind, created_at DESC);

CREATE INDEX IF NOT EXISTS score_write_events_user_kind_restaurant_idx
  ON public.score_write_events (user_id, kind, restaurant_key, created_at DESC);

ALTER TABLE public.score_write_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.score_write_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.score_write_events TO service_role;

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
    AND created_at >= date_trunc('day', timezone('utc', now()));

  IF daily_count >= daily_cap THEN
    RAISE EXCEPTION '%', daily_message;
  END IF;

  SELECT COUNT(*) INTO weekly_count
  FROM public.score_write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND restaurant_key = place
    AND created_at > now() - interval '7 days';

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

-- Sorts after prepare_meal_rating / normalize_restaurant_review so keys exist.
DROP TRIGGER IF EXISTS score_limit_meal_rating ON public.meal_ratings;
CREATE TRIGGER score_limit_meal_rating
  BEFORE INSERT ON public.meal_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_score_write_limit();

DROP TRIGGER IF EXISTS score_limit_restaurant_review ON public.restaurant_reviews;
CREATE TRIGGER score_limit_restaurant_review
  BEFORE INSERT ON public.restaurant_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_score_write_limit();

DROP TRIGGER IF EXISTS score_limit_verdict ON public.posts;
CREATE TRIGGER score_limit_verdict
  BEFORE INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_score_write_limit();
