/*
  Saved-item alerts.

  Diners can save dishes as well as restaurants. After a score refresh,
  a saved restaurant or dish writes an in-app alert when its rating band
  moves, or when its typical price rises or falls by at least 15% and
  $1. Alerts require 5 samples, 3 distinct visible diners, and medium or
  high confidence, so one scan cannot trigger a notice.

  Generation is idempotent: a watch row stores the last observed band
  and price, a 7-day cooldown applies per diner and item, and each diner
  gets at most 8 saved-item alerts in 24 hours. A NULL last_band means
  there is no baseline yet. The first reliable score sets that baseline
  without alerting. A change held back by the cooldown or the daily cap
  keeps the old baseline so a later refresh can deliver it. Restaurant
  typical price uses the same per-diner receipt cap as the score.
  Concurrent refreshes serialize on the existing score-refresh advisory
  lock. Hidden diners are skipped. Alerts never include another diner's
  receipt or private profile fields.

  saved_changes is a new notification preference, on by default.
  Restaurant band alerts still honor bitter_trends as well.
*/

CREATE TABLE IF NOT EXISTS public.dish_favorites (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  city_key TEXT NOT NULL,
  restaurant_key TEXT NOT NULL,
  item_key TEXT NOT NULL,
  item_name TEXT NOT NULL,
  restaurant_name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, city_key, restaurant_key, item_key),
  CONSTRAINT dish_favorites_item_name_len CHECK (char_length(btrim(item_name)) BETWEEN 1 AND 80),
  CONSTRAINT dish_favorites_restaurant_name_len CHECK (char_length(btrim(restaurant_name)) BETWEEN 1 AND 80),
  CONSTRAINT dish_favorites_city_len CHECK (char_length(city) <= 80)
);

ALTER TABLE public.dish_favorites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own dish favorites"
  ON public.dish_favorites FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own dish favorites"
  ON public.dish_favorites FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own dish favorites"
  ON public.dish_favorites FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.dish_favorites FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.dish_favorites TO authenticated;
GRANT ALL ON TABLE public.dish_favorites TO service_role;

CREATE INDEX IF NOT EXISTS dish_favorites_item_idx
  ON public.dish_favorites (city_key, restaurant_key, item_key, created_at DESC, user_id);

CREATE OR REPLACE FUNCTION public.normalize_dish_favorite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.item_name := TRIM(REGEXP_REPLACE(COALESCE(NEW.item_name, ''), '\s+', ' ', 'g'));
  NEW.restaurant_name := TRIM(REGEXP_REPLACE(COALESCE(NEW.restaurant_name, ''), '\s+', ' ', 'g'));
  NEW.city := TRIM(REGEXP_REPLACE(COALESCE(NEW.city, ''), '\s+', ' ', 'g'));
  NEW.item_key := public.item_key(NEW.item_name);
  NEW.restaurant_key := public.restaurant_key(NEW.restaurant_name);
  NEW.city_key := public.city_key(NEW.city);
  IF NEW.item_key = '' OR NEW.restaurant_key = '' OR NEW.city_key = '' THEN
    RAISE EXCEPTION 'Dish, restaurant, and city are required';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_dish_favorite ON public.dish_favorites;
CREATE TRIGGER normalize_dish_favorite
  BEFORE INSERT OR UPDATE ON public.dish_favorites
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_dish_favorite();

CREATE TABLE IF NOT EXISTS public.saved_item_watch (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('restaurant', 'dish')),
  restaurant_key TEXT NOT NULL,
  city_key TEXT NOT NULL,
  item_key TEXT NOT NULL DEFAULT '',
  last_band TEXT,
  last_price NUMERIC,
  last_alert_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_kind, restaurant_key, city_key, item_key)
);

ALTER TABLE public.saved_item_watch ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.saved_item_watch FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.saved_item_watch TO service_role;

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS saved_changes BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS item_name TEXT;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN (
    'like',
    'comment',
    'follow',
    'go_verdict',
    'content_hidden',
    'content_unhidden',
    'appeal_upheld',
    'appeal_restored',
    'bitter_trend',
    'dish_trend',
    'saved_price_change',
    'budget_reminder',
    'moderation',
    'account_security'
  ));

CREATE OR REPLACE FUNCTION public.lock_notification_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.user_id := OLD.user_id;
  NEW.actor_id := OLD.actor_id;
  NEW.kind := OLD.kind;
  IF NEW.post_id IS NOT NULL THEN
    NEW.post_id := OLD.post_id;
  END IF;
  NEW.body := OLD.body;
  NEW.target_type := OLD.target_type;
  NEW.target_id := OLD.target_id;
  NEW.reason := OLD.reason;
  NEW.restaurant_name := OLD.restaurant_name;
  NEW.city := OLD.city;
  NEW.item_name := OLD.item_name;
  NEW.created_at := OLD.created_at;
  IF OLD.read_at IS NOT NULL OR NEW.read_at IS NULL THEN
    NEW.read_at := OLD.read_at;
  ELSE
    NEW.read_at := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.saved_alert_min_samples()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 5; $$;

CREATE OR REPLACE FUNCTION public.saved_alert_min_diners()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 3; $$;

CREATE OR REPLACE FUNCTION public.saved_alert_cooldown()
RETURNS interval LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT interval '7 days'; $$;

CREATE OR REPLACE FUNCTION public.saved_alert_daily_cap()
RETURNS integer LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 8; $$;

CREATE OR REPLACE FUNCTION public.saved_alert_price_ratio()
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 0.15; $$;

CREATE OR REPLACE FUNCTION public.saved_alert_price_abs()
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$ SELECT 1.00; $$;

CREATE OR REPLACE FUNCTION public.saved_band_label(p_band text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$
  SELECT CASE p_band
    WHEN 'sweet' THEN 'Sweet deal'
    WHEN 'solid' THEN 'Solid'
    WHEN 'meh' THEN 'Meh'
    WHEN 'bitter' THEN 'Bitter - avoid'
    ELSE 'updated'
  END;
$$;

CREATE OR REPLACE FUNCTION public.saved_price_moved(p_old numeric, p_new numeric)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$
  SELECT p_old IS NOT NULL
    AND p_new IS NOT NULL
    AND p_old > 0
    AND p_new > 0
    AND abs(p_new - p_old) >= public.saved_alert_price_abs()
    AND abs(p_new - p_old) / p_old >= public.saved_alert_price_ratio();
$$;

CREATE OR REPLACE FUNCTION public.restaurant_distinct_diners(p_restaurant_key text, p_city_key text)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(DISTINCT r.user_id)::integer
  FROM public.receipts r
  WHERE r.restaurant_key = p_restaurant_key
    AND r.city_key = COALESCE(p_city_key, '')
    AND r.total > 0
    AND NOT public.is_user_hidden(r.user_id);
$$;

CREATE OR REPLACE FUNCTION public.dish_distinct_diners(
  p_restaurant_key text,
  p_city_key text,
  p_item_key text
)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(DISTINCT r.user_id)::integer
  FROM public.line_items li
  JOIN public.receipts r ON r.id = li.receipt_id
  WHERE r.restaurant_key = p_restaurant_key
    AND r.city_key = COALESCE(p_city_key, '')
    AND public.item_key(li.item_name) = p_item_key
    AND r.total > 0
    AND NOT public.is_user_hidden(r.user_id);
$$;

CREATE OR REPLACE FUNCTION public.restaurant_typical_price(p_restaurant_key text, p_city_key text)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ranked.total)
  FROM (
    SELECT
      r.total,
      ROW_NUMBER() OVER (
        PARTITION BY r.user_id, COALESCE(r.restaurant_key, ''), COALESCE(r.city_key, '')
        ORDER BY r.created_at DESC, r.id
      ) AS user_rank
    FROM public.receipts r
    WHERE r.restaurant_key = p_restaurant_key
      AND r.city_key = COALESCE(p_city_key, '')
      AND r.total > 0
      AND NOT public.is_user_hidden(r.user_id)
  ) ranked
  WHERE ranked.user_rank <= public.bitter_user_receipt_cap();
$$;

CREATE OR REPLACE FUNCTION public.saved_score_ready(
  p_sample_count integer,
  p_confidence text,
  p_diners integer
)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE
SET search_path = public, pg_temp AS $$
  SELECT COALESCE(p_sample_count, 0) >= public.saved_alert_min_samples()
    AND COALESCE(p_diners, 0) >= public.saved_alert_min_diners()
    AND p_confidence IN ('med', 'high');
$$;

CREATE OR REPLACE FUNCTION public.default_notification_preferences(p_user uuid)
RETURNS public.notification_preferences
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    p_user,
    true,
    true,
    true,
    true,
    true,
    true,
    now(),
    true;
$$;

DROP FUNCTION IF EXISTS public.set_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean);

CREATE OR REPLACE FUNCTION public.set_my_notification_preferences(
  p_likes boolean,
  p_comments boolean,
  p_follows boolean,
  p_go_verdicts boolean,
  p_bitter_trends boolean,
  p_budget_reminders boolean,
  p_saved_changes boolean DEFAULT true
)
RETURNS public.notification_preferences
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  prefs public.notification_preferences;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_likes IS NULL OR p_comments IS NULL OR p_follows IS NULL
     OR p_go_verdicts IS NULL OR p_bitter_trends IS NULL
     OR p_budget_reminders IS NULL OR p_saved_changes IS NULL THEN
    RAISE EXCEPTION 'notification preference required';
  END IF;

  INSERT INTO public.notification_preferences (
    user_id, likes, comments, follows, go_verdicts, bitter_trends, budget_reminders, saved_changes, updated_at
  ) VALUES (
    diner, p_likes, p_comments, p_follows, p_go_verdicts, p_bitter_trends, p_budget_reminders, p_saved_changes, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    likes = EXCLUDED.likes,
    comments = EXCLUDED.comments,
    follows = EXCLUDED.follows,
    go_verdicts = EXCLUDED.go_verdicts,
    bitter_trends = EXCLUDED.bitter_trends,
    budget_reminders = EXCLUDED.budget_reminders,
    saved_changes = EXCLUDED.saved_changes,
    updated_at = now();

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = diner;
  RETURN prefs;
END;
$$;

CREATE OR REPLACE FUNCTION public.notification_kind_enabled(p_user uuid, p_kind text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  prefs public.notification_preferences;
BEGIN
  IF p_kind IN (
    'moderation',
    'account_security',
    'content_hidden',
    'content_unhidden',
    'appeal_upheld',
    'appeal_restored'
  ) THEN
    RETURN true;
  END IF;

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = p_user;

  IF NOT FOUND THEN
    RETURN true;
  END IF;

  IF p_kind = 'like' THEN
    RETURN prefs.likes;
  ELSIF p_kind = 'comment' THEN
    RETURN prefs.comments;
  ELSIF p_kind = 'follow' THEN
    RETURN prefs.follows;
  ELSIF p_kind = 'go_verdict' THEN
    RETURN prefs.go_verdicts;
  ELSIF p_kind = 'bitter_trend' THEN
    RETURN prefs.bitter_trends AND prefs.saved_changes;
  ELSIF p_kind IN ('dish_trend', 'saved_price_change') THEN
    RETURN prefs.saved_changes;
  ELSIF p_kind = 'budget_reminder' THEN
    RETURN prefs.budget_reminders;
  END IF;
  RETURN false;
END;
$$;

DROP FUNCTION IF EXISTS public.notification_target_key(text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.notification_target_key(
  p_kind text,
  p_post_id uuid,
  p_restaurant_name text,
  p_city text,
  p_item_name text DEFAULT NULL
)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_kind = 'follow' THEN 'follow'
    WHEN p_kind = 'budget_reminder' THEN 'budget'
    WHEN p_kind IN ('moderation', 'account_security') THEN COALESCE(p_post_id::text, p_kind)
    WHEN p_kind = 'bitter_trend' THEN
      COALESCE(public.restaurant_key(p_restaurant_name), '') || '|' || COALESCE(public.city_key(p_city), '')
    WHEN p_kind IN ('dish_trend', 'saved_price_change') THEN
      COALESCE(public.restaurant_key(p_restaurant_name), '') || '|' ||
      COALESCE(public.city_key(p_city), '') || '|' ||
      COALESCE(public.item_key(COALESCE(p_item_name, '')), '')
    ELSE COALESCE(p_post_id::text, '')
  END;
$$;

DROP FUNCTION IF EXISTS public.try_insert_notification(uuid, uuid, text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.try_insert_notification(
  p_user_id uuid,
  p_actor_id uuid,
  p_kind text,
  p_post_id uuid,
  p_restaurant_name text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_item_name text DEFAULT NULL,
  p_body text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_key text;
  v_target_key text;
  last_at timestamptz;
  place text;
  place_city text;
  dish text;
  notice text;
BEGIN
  IF p_user_id IS NULL OR p_kind IS NULL THEN
    RETURN false;
  END IF;
  IF p_actor_id IS NOT NULL AND p_actor_id = p_user_id
     AND p_kind NOT IN ('budget_reminder', 'moderation', 'account_security') THEN
    RETURN false;
  END IF;
  IF public.is_user_hidden(p_user_id) THEN
    RETURN false;
  END IF;
  IF p_actor_id IS NOT NULL AND public.is_user_hidden(p_actor_id) THEN
    RETURN false;
  END IF;
  IF public.diners_block_each_other(p_user_id, p_actor_id) THEN
    RETURN false;
  END IF;
  IF NOT public.notification_kind_enabled(p_user_id, p_kind) THEN
    RETURN false;
  END IF;

  v_actor_key := COALESCE(p_actor_id::text, 'system');
  v_target_key := public.notification_target_key(
    p_kind, p_post_id, p_restaurant_name, p_city, p_item_name
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      jsonb_build_array(p_user_id, v_actor_key, p_kind, v_target_key)::text,
      0
    )
  );

  SELECT d.last_notified_at INTO last_at
  FROM public.notification_dedupe d
  WHERE d.user_id = p_user_id
    AND d.actor_key = v_actor_key
    AND d.kind = p_kind
    AND d.target_key = v_target_key;

  IF last_at IS NOT NULL AND last_at > now() - interval '24 hours' THEN
    RETURN false;
  END IF;

  place := NULLIF(btrim(COALESCE(p_restaurant_name, '')), '');
  place_city := NULLIF(btrim(COALESCE(p_city, '')), '');
  dish := NULLIF(btrim(COALESCE(p_item_name, '')), '');
  notice := NULLIF(btrim(COALESCE(p_body, '')), '');
  IF p_post_id IS NOT NULL AND (place IS NULL OR place_city IS NULL) THEN
    SELECT
      COALESCE(place, NULLIF(btrim(p.restaurant_name), '')),
      COALESCE(place_city, NULLIF(btrim(p.city), ''))
    INTO place, place_city
    FROM public.posts p
    WHERE p.id = p_post_id;
  END IF;

  INSERT INTO public.notifications (
    user_id, actor_id, kind, post_id, restaurant_name, city, item_name, body
  ) VALUES (
    p_user_id, p_actor_id, p_kind, p_post_id, place, place_city, dish, notice
  );

  INSERT INTO public.notification_dedupe (
    user_id, actor_key, kind, target_key, last_notified_at
  ) VALUES (
    p_user_id, v_actor_key, p_kind, v_target_key, now()
  )
  ON CONFLICT (user_id, actor_key, kind, target_key)
  DO UPDATE SET last_notified_at = now();

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.saved_alert_under_cap(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(*) < public.saved_alert_daily_cap()
  FROM public.notifications n
  WHERE n.user_id = p_user
    AND n.kind IN ('bitter_trend', 'dish_trend', 'saved_price_change')
    AND n.created_at > now() - interval '24 hours';
$$;

DROP FUNCTION IF EXISTS public.try_saved_item_alert(uuid, text, text, text, text, text, text, text, text, text);

CREATE OR REPLACE FUNCTION public.try_saved_item_alert(
  p_user_id uuid,
  p_kind text,
  p_restaurant_name text,
  p_city text,
  p_item_name text,
  p_body text,
  p_item_kind text,
  p_restaurant_key text,
  p_city_key text,
  p_item_key text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  watch public.saved_item_watch;
  inserted boolean := false;
BEGIN
  IF p_user_id IS NULL OR public.is_user_hidden(p_user_id) THEN
    RETURN 'skipped';
  END IF;
  IF NOT public.saved_alert_under_cap(p_user_id) THEN
    RETURN 'deferred';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      jsonb_build_array(p_user_id, p_item_kind, p_restaurant_key, p_city_key, COALESCE(p_item_key, ''))::text,
      1
    )
  );

  SELECT * INTO watch
  FROM public.saved_item_watch
  WHERE user_id = p_user_id
    AND item_kind = p_item_kind
    AND restaurant_key = p_restaurant_key
    AND city_key = p_city_key
    AND item_key = COALESCE(p_item_key, '');

  IF FOUND AND watch.last_alert_at IS NOT NULL
     AND watch.last_alert_at > now() - public.saved_alert_cooldown() THEN
    RETURN 'deferred';
  END IF;

  inserted := public.try_insert_notification(
    p_user_id, NULL, p_kind, NULL, p_restaurant_name, p_city, p_item_name, p_body
  );

  IF inserted THEN
    UPDATE public.saved_item_watch
    SET last_alert_at = now(), updated_at = now()
    WHERE user_id = p_user_id
      AND item_kind = p_item_kind
      AND restaurant_key = p_restaurant_key
      AND city_key = p_city_key
      AND item_key = COALESCE(p_item_key, '');
    RETURN 'sent';
  END IF;
  -- Preference off (or another insert rule): the diner opted out, so the
  -- change is consumed rather than delivered later.
  RETURN 'skipped';
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_saved_item_watch(
  p_user_id uuid,
  p_item_kind text,
  p_restaurant_key text,
  p_city_key text,
  p_item_key text,
  p_band text,
  p_price numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.saved_item_watch (
    user_id, item_kind, restaurant_key, city_key, item_key, last_band, last_price, updated_at
  ) VALUES (
    p_user_id, p_item_kind, p_restaurant_key, COALESCE(p_city_key, ''), COALESCE(p_item_key, ''),
    p_band, p_price, now()
  )
  ON CONFLICT (user_id, item_kind, restaurant_key, city_key, item_key)
  DO UPDATE SET
    last_band = EXCLUDED.last_band,
    last_price = EXCLUDED.last_price,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.generate_saved_item_alerts(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
  score record;
  fav record;
  dish record;
  watch public.saved_item_watch;
  diners integer;
  price numeric;
  body text;
  ready boolean;
  outcome text;
BEGIN
  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
  END IF;

  FOR score IN
    SELECT s.restaurant_key, s.city_key, s.restaurant_name, s.city, s.band, s.confidence, s.sample_count
    FROM public.restaurant_bitter_scores s
    WHERE (NOT scoped OR s.city_key = ANY (cities))
      AND EXISTS (
        SELECT 1 FROM public.restaurant_favorites f
        WHERE f.restaurant_key = s.restaurant_key
      )
  LOOP
    diners := public.restaurant_distinct_diners(score.restaurant_key, score.city_key);
    price := public.restaurant_typical_price(score.restaurant_key, score.city_key);
    ready := public.saved_score_ready(score.sample_count, score.confidence, diners);

    FOR fav IN
      SELECT f.user_id
      FROM public.restaurant_favorites f
      WHERE f.restaurant_key = score.restaurant_key
        AND NOT public.is_user_hidden(f.user_id)
      ORDER BY f.created_at DESC, f.user_id
    LOOP
      SELECT * INTO watch
      FROM public.saved_item_watch
      WHERE user_id = fav.user_id
        AND item_kind = 'restaurant'
        AND restaurant_key = score.restaurant_key
        AND city_key = score.city_key
        AND item_key = '';

      IF NOT FOUND OR watch.last_band IS NULL THEN
        -- Baseline only once the score is reliable, so the first
        -- trustworthy band does not read as a "move" from an early,
        -- low-confidence one.
        IF ready THEN
          PERFORM public.upsert_saved_item_watch(
            fav.user_id, 'restaurant', score.restaurant_key, score.city_key, '', score.band, price
          );
        ELSIF NOT FOUND THEN
          PERFORM public.upsert_saved_item_watch(
            fav.user_id, 'restaurant', score.restaurant_key, score.city_key, '', NULL, NULL
          );
        END IF;
        CONTINUE;
      END IF;

      IF NOT ready THEN
        CONTINUE;
      END IF;

      outcome := NULL;
      IF watch.last_band IS DISTINCT FROM score.band THEN
        body := score.restaurant_name || ' moved to ' || public.saved_band_label(score.band);
        outcome := public.try_saved_item_alert(
          fav.user_id, 'bitter_trend', score.restaurant_name, score.city, NULL, body,
          'restaurant', score.restaurant_key, score.city_key, ''
        );
      ELSIF public.saved_price_moved(watch.last_price, price) THEN
        body := CASE
          WHEN price > watch.last_price THEN score.restaurant_name || ' typical price rose to $' || trim(to_char(price, '999990.00'))
          ELSE score.restaurant_name || ' typical price fell to $' || trim(to_char(price, '999990.00'))
        END;
        outcome := public.try_saved_item_alert(
          fav.user_id, 'saved_price_change', score.restaurant_name, score.city, NULL, body,
          'restaurant', score.restaurant_key, score.city_key, ''
        );
      END IF;

      -- A change held back by the 7-day cooldown or the daily cap stays
      -- pending: keep the old band and price so it is delivered later.
      IF outcome IS DISTINCT FROM 'deferred' THEN
        PERFORM public.upsert_saved_item_watch(
          fav.user_id, 'restaurant', score.restaurant_key, score.city_key, '', score.band, price
        );
      END IF;
    END LOOP;
  END LOOP;

  FOR dish IN
    SELECT d.city_key, d.restaurant_key, d.item_key, d.item_name, d.restaurant_name, d.city,
           d.band, d.confidence, d.sample_count, d.typical_price
    FROM public.city_dish_scores d
    WHERE (NOT scoped OR d.city_key = ANY (cities))
      AND EXISTS (
        SELECT 1 FROM public.dish_favorites f
        WHERE f.city_key = d.city_key
          AND f.restaurant_key = d.restaurant_key
          AND f.item_key = d.item_key
      )
  LOOP
    diners := public.dish_distinct_diners(dish.restaurant_key, dish.city_key, dish.item_key);
    ready := public.saved_score_ready(dish.sample_count, dish.confidence, diners);

    FOR fav IN
      SELECT f.user_id
      FROM public.dish_favorites f
      WHERE f.city_key = dish.city_key
        AND f.restaurant_key = dish.restaurant_key
        AND f.item_key = dish.item_key
        AND NOT public.is_user_hidden(f.user_id)
      ORDER BY f.created_at DESC, f.user_id
    LOOP
      SELECT * INTO watch
      FROM public.saved_item_watch
      WHERE user_id = fav.user_id
        AND item_kind = 'dish'
        AND restaurant_key = dish.restaurant_key
        AND city_key = dish.city_key
        AND item_key = dish.item_key;

      IF NOT FOUND OR watch.last_band IS NULL THEN
        IF ready THEN
          PERFORM public.upsert_saved_item_watch(
            fav.user_id, 'dish', dish.restaurant_key, dish.city_key, dish.item_key, dish.band, dish.typical_price
          );
        ELSIF NOT FOUND THEN
          PERFORM public.upsert_saved_item_watch(
            fav.user_id, 'dish', dish.restaurant_key, dish.city_key, dish.item_key, NULL, NULL
          );
        END IF;
        CONTINUE;
      END IF;

      IF NOT ready THEN
        CONTINUE;
      END IF;

      outcome := NULL;
      IF watch.last_band IS DISTINCT FROM dish.band THEN
        body := dish.item_name || ' at ' || dish.restaurant_name || ' moved to ' || public.saved_band_label(dish.band);
        outcome := public.try_saved_item_alert(
          fav.user_id, 'dish_trend', dish.restaurant_name, dish.city, dish.item_name, body,
          'dish', dish.restaurant_key, dish.city_key, dish.item_key
        );
      ELSIF public.saved_price_moved(watch.last_price, dish.typical_price) THEN
        body := CASE
          WHEN dish.typical_price > watch.last_price THEN
            dish.item_name || ' at ' || dish.restaurant_name || ' typical price rose to $' || trim(to_char(dish.typical_price, '999990.00'))
          ELSE
            dish.item_name || ' at ' || dish.restaurant_name || ' typical price fell to $' || trim(to_char(dish.typical_price, '999990.00'))
        END;
        outcome := public.try_saved_item_alert(
          fav.user_id, 'saved_price_change', dish.restaurant_name, dish.city, dish.item_name, body,
          'dish', dish.restaurant_key, dish.city_key, dish.item_key
        );
      END IF;

      IF outcome IS DISTINCT FROM 'deferred' THEN
        PERFORM public.upsert_saved_item_watch(
          fav.user_id, 'dish', dish.restaurant_key, dish.city_key, dish.item_key, dish.band, dish.typical_price
        );
      END IF;
    END LOOP;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.seed_saved_item_watch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  score record;
  dish record;
BEGIN
  IF TG_TABLE_NAME = 'restaurant_favorites' THEN
    FOR score IN
      SELECT s.restaurant_key, s.city_key, s.band, s.confidence, s.sample_count
      FROM public.restaurant_bitter_scores s
      WHERE s.restaurant_key = NEW.restaurant_key
    LOOP
      IF public.saved_score_ready(
        score.sample_count,
        score.confidence,
        public.restaurant_distinct_diners(score.restaurant_key, score.city_key)
      ) THEN
        PERFORM public.upsert_saved_item_watch(
          NEW.user_id,
          'restaurant',
          score.restaurant_key,
          score.city_key,
          '',
          score.band,
          public.restaurant_typical_price(score.restaurant_key, score.city_key)
        );
      ELSE
        PERFORM public.upsert_saved_item_watch(
          NEW.user_id, 'restaurant', score.restaurant_key, score.city_key, '', NULL, NULL
        );
      END IF;
    END LOOP;
  ELSIF TG_TABLE_NAME = 'dish_favorites' THEN
    SELECT d.band, d.typical_price, d.confidence, d.sample_count INTO dish
    FROM public.city_dish_scores d
    WHERE d.city_key = NEW.city_key
      AND d.restaurant_key = NEW.restaurant_key
      AND d.item_key = NEW.item_key;
    IF FOUND AND public.saved_score_ready(
      dish.sample_count,
      dish.confidence,
      public.dish_distinct_diners(NEW.restaurant_key, NEW.city_key, NEW.item_key)
    ) THEN
      PERFORM public.upsert_saved_item_watch(
        NEW.user_id, 'dish', NEW.restaurant_key, NEW.city_key, NEW.item_key, dish.band, dish.typical_price
      );
    ELSE
      -- No score yet, or not reliable yet. NULL band marks "no baseline";
      -- generation sets it the first time the score is ready, without alerting.
      PERFORM public.upsert_saved_item_watch(
        NEW.user_id, 'dish', NEW.restaurant_key, NEW.city_key, NEW.item_key, NULL, NULL
      );
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS seed_restaurant_saved_watch ON public.restaurant_favorites;
CREATE TRIGGER seed_restaurant_saved_watch
  AFTER INSERT ON public.restaurant_favorites
  FOR EACH ROW
  EXECUTE FUNCTION public.seed_saved_item_watch();

DROP TRIGGER IF EXISTS seed_dish_saved_watch ON public.dish_favorites;
CREATE TRIGGER seed_dish_saved_watch
  AFTER INSERT ON public.dish_favorites
  FOR EACH ROW
  EXECUTE FUNCTION public.seed_saved_item_watch();

CREATE OR REPLACE FUNCTION public.notify_bitter_trend()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Score refresh deletes and reinserts rows. Meaningful alerts run from
  -- generate_saved_item_alerts after the rebuild, with sample gates.
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cities text[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(872314, 1);

  IF p_city_keys IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
  END IF;

  PERFORM public.refresh_bitter_scores_compute(p_city_keys);
  PERFORM public.snapshot_bitter_score_weeks(p_city_keys);

  DELETE FROM public.item_bitter_score_weeks w
  WHERE (p_city_keys IS NULL OR w.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1 FROM public.item_bitter_scores s
      WHERE s.restaurant_key = w.restaurant_key
        AND s.city_key = w.city_key
        AND s.item_key = w.item_key
    );
  PERFORM public.refresh_city_dish_scores(p_city_keys);
  PERFORM public.generate_saved_item_alerts(p_city_keys);
END;
$$;

DROP FUNCTION IF EXISTS public.list_my_notifications(integer, timestamptz, uuid);

CREATE OR REPLACE FUNCTION public.list_my_notifications(
  p_limit integer DEFAULT 30,
  p_cursor_created_at timestamptz DEFAULT NULL,
  p_cursor_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  user_id uuid,
  actor_id uuid,
  kind text,
  post_id uuid,
  created_at timestamptz,
  read_at timestamptz,
  restaurant_name text,
  city text,
  actor_name text,
  post_hidden boolean,
  post_missing boolean,
  receipt_id uuid,
  body text,
  target_type text,
  target_id uuid,
  reason text,
  item_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  row_limit integer;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  row_limit := LEAST(GREATEST(COALESCE(p_limit, 30), 1), 50);

  RETURN QUERY
  SELECT
    n.id,
    n.user_id,
    n.actor_id,
    n.kind,
    n.post_id,
    n.created_at,
    n.read_at,
    COALESCE(n.restaurant_name, p.restaurant_name),
    COALESCE(n.city, p.city),
    CASE
      WHEN n.actor_id IS NULL THEN 'BiteBack'
      WHEN NOT public.notification_visible_to_owner(n.actor_id, diner) THEN 'BiteBack'
      ELSE COALESCE(NULLIF(btrim(u.display_name), ''), 'A diner')
    END,
    (p.id IS NOT NULL AND p.hidden_at IS NOT NULL),
    (
      n.kind IN ('like', 'comment', 'go_verdict')
      AND (n.post_id IS NULL OR p.id IS NULL)
    ),
    p.receipt_id,
    n.body,
    n.target_type,
    n.target_id,
    n.reason,
    n.item_name
  FROM public.notifications n
  LEFT JOIN public.users u ON u.id = n.actor_id
  LEFT JOIN public.posts p ON p.id = n.post_id
  WHERE n.user_id = diner
    AND (n.kind IN ('moderation','account_security','content_hidden','content_unhidden','appeal_upheld','appeal_restored') OR public.notification_visible_to_owner(n.actor_id, diner))
    AND (
      p_cursor_created_at IS NULL
      OR n.created_at < p_cursor_created_at
      OR (n.created_at = p_cursor_created_at AND n.id < p_cursor_id)
    )
  ORDER BY n.created_at DESC, n.id DESC
  LIMIT row_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.normalize_dish_favorite() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_min_samples() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_min_diners() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_cooldown() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_daily_cap() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_price_ratio() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_price_abs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_band_label(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_price_moved(numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restaurant_distinct_diners(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dish_distinct_diners(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restaurant_typical_price(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_score_ready(integer, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.saved_alert_under_cap(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.try_saved_item_alert(uuid, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_saved_item_watch(uuid, text, text, text, text, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_saved_item_alerts(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seed_saved_item_watch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_bitter_trend() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_target_key(text, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.try_insert_notification(uuid, uuid, text, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lock_notification_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.default_notification_preferences(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_kind_enabled(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_my_notifications(integer, timestamptz, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.normalize_dish_favorite() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_min_samples() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_min_diners() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_cooldown() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_daily_cap() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_price_ratio() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_price_abs() TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_band_label(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_price_moved(numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.restaurant_distinct_diners(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.dish_distinct_diners(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.restaurant_typical_price(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_score_ready(integer, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.saved_alert_under_cap(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.try_saved_item_alert(uuid, text, text, text, text, text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.upsert_saved_item_watch(uuid, text, text, text, text, text, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.generate_saved_item_alerts(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.seed_saved_item_watch() TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_bitter_trend() TO service_role;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.notification_target_key(text, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.try_insert_notification(uuid, uuid, text, uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.lock_notification_update() TO service_role;
GRANT EXECUTE ON FUNCTION public.default_notification_preferences(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.notification_kind_enabled(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_my_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_my_notifications(integer, timestamptz, uuid) TO authenticated, service_role;
