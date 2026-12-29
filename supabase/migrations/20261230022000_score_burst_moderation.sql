/*
  Detect rating bursts: 6 or more meal ratings for one restaurant and
  city in 2 hours from accounts that are under 24 hours old or have
  fewer than 2 scored receipts. Flagged ratings stay stored for the
  diner and drop out of Bitter Scale refresh until a moderator clears
  or confirms the flag.

  Moderators see pending flags on the review queue and the action log.
*/

CREATE TABLE IF NOT EXISTS public.score_abuse_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_key TEXT NOT NULL,
  city_key TEXT NOT NULL DEFAULT '',
  restaurant_name TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  rating_count INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cleared', 'confirmed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS score_abuse_flags_status_created_idx
  ON public.score_abuse_flags (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS score_abuse_flags_pending_place_uidx
  ON public.score_abuse_flags (restaurant_key, city_key)
  WHERE status = 'pending';

ALTER TABLE public.score_abuse_flags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Moderators can read score abuse flags"
  ON public.score_abuse_flags FOR SELECT
  TO authenticated
  USING (public.is_moderator());

REVOKE ALL ON TABLE public.score_abuse_flags FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.score_abuse_flags TO authenticated;
GRANT ALL ON TABLE public.score_abuse_flags TO service_role;

ALTER TABLE public.meal_ratings
  DROP CONSTRAINT IF EXISTS meal_ratings_score_flag_id_fkey;
ALTER TABLE public.meal_ratings
  ADD CONSTRAINT meal_ratings_score_flag_id_fkey
  FOREIGN KEY (score_flag_id) REFERENCES public.score_abuse_flags(id) ON DELETE SET NULL;

DO $$
DECLARE
  cname text;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.moderation_actions'::regclass
      AND con.contype = 'c'
      AND (
        pg_get_constraintdef(con.oid) ILIKE '%action%'
        OR pg_get_constraintdef(con.oid) ILIKE '%target_type%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.moderation_actions DROP CONSTRAINT %I', cname);
  END LOOP;
END $$;

ALTER TABLE public.moderation_actions
  ADD CONSTRAINT moderation_actions_action_check
  CHECK (action IN (
    'hide',
    'unhide',
    'role_grant',
    'role_revoke',
    'appeal_uphold',
    'appeal_restore',
    'score_flag',
    'score_clear',
    'score_confirm'
  ));

ALTER TABLE public.moderation_actions
  ADD CONSTRAINT moderation_actions_target_type_check
  CHECK (target_type IN (
    'post',
    'comment',
    'review',
    'user',
    'appeal',
    'score_flag'
  ));

CREATE OR REPLACE FUNCTION public.prepare_meal_rating()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_owner UUID;
  receipt_total NUMERIC;
  receipt_restaurant_key TEXT;
  receipt_city_key TEXT;
  line_receipt UUID;
  line_name TEXT;
BEGIN
  -- Burst detection updates score flags on other diners' rows.
  IF TG_OP = 'UPDATE' AND current_setting('app.score_flag_write', true) = 'on' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    NEW.receipt_id := OLD.receipt_id;
    NEW.line_item_id := OLD.line_item_id;
    NEW.user_id := OLD.user_id;
  END IF;

  IF auth.role() = 'authenticated' THEN
    NEW.user_id := auth.uid();
  END IF;

  IF NEW.user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to rate a meal';
  END IF;

  SELECT r.user_id, r.total, r.restaurant_key, r.city_key
    INTO receipt_owner, receipt_total, receipt_restaurant_key, receipt_city_key
  FROM public.receipts r
  WHERE r.id = NEW.receipt_id;

  IF receipt_owner IS NULL THEN
    RAISE EXCEPTION 'Receipt not found';
  END IF;

  IF receipt_owner IS DISTINCT FROM NEW.user_id THEN
    RAISE EXCEPTION 'You can only rate your own receipt';
  END IF;

  IF receipt_total IS NULL OR receipt_total <= 0 THEN
    RAISE EXCEPTION 'Save the receipt before rating it';
  END IF;

  NEW.restaurant_key := COALESCE(receipt_restaurant_key, '');
  NEW.city_key := COALESCE(receipt_city_key, '');

  IF NEW.line_item_id IS NULL THEN
    NEW.item_key := NULL;
  ELSE
    SELECT li.receipt_id, li.item_name
      INTO line_receipt, line_name
    FROM public.line_items li
    WHERE li.id = NEW.line_item_id;

    IF line_receipt IS NULL OR line_receipt IS DISTINCT FROM NEW.receipt_id THEN
      RAISE EXCEPTION 'Line item does not belong to this receipt';
    END IF;

    NEW.item_key := public.item_key(line_name);
    IF NEW.item_key = '' THEN
      RAISE EXCEPTION 'Line item name is required';
    END IF;
  END IF;

  IF NEW.note IS NOT NULL THEN
    NEW.note := NULLIF(BTRIM(NEW.note), '');
    IF NEW.note IS NOT NULL AND char_length(NEW.note) > 280 THEN
      RAISE EXCEPTION 'Note is too long';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_meal_rating() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_meal_rating() TO service_role;

CREATE OR REPLACE FUNCTION public.detect_score_rating_burst()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  burst_count integer;
  flag_id uuid;
  place_name text;
  place_city text;
BEGIN
  IF NEW.restaurant_key IS NULL OR NEW.restaurant_key = '' THEN
    RETURN NEW;
  END IF;

  IF public.bitter_account_factor(NEW.user_id) >= 1 THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO burst_count
  FROM public.meal_ratings mr
  WHERE mr.restaurant_key = NEW.restaurant_key
    AND mr.city_key = NEW.city_key
    AND mr.created_at > now() - interval '2 hours'
    AND public.bitter_account_factor(mr.user_id) < 1;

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

  IF flag_id IS NULL THEN
    INSERT INTO public.score_abuse_flags (
      restaurant_key, city_key, restaurant_name, city, rating_count, window_started_at
    ) VALUES (
      NEW.restaurant_key,
      NEW.city_key,
      COALESCE(place_name, NEW.restaurant_key),
      COALESCE(place_city, ''),
      burst_count,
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
    SET rating_count = burst_count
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
    AND NOT mr.score_excluded;
  PERFORM set_config('app.score_flag_write', 'off', true);

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.detect_score_rating_burst() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.detect_score_rating_burst() TO service_role;

DROP TRIGGER IF EXISTS detect_score_rating_burst ON public.meal_ratings;
CREATE TRIGGER detect_score_rating_burst
  AFTER INSERT ON public.meal_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.detect_score_rating_burst();

CREATE OR REPLACE FUNCTION public.list_open_score_flags(
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  restaurant_key text,
  city_key text,
  restaurant_name text,
  city text,
  rating_count integer,
  window_started_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  PERFORM public.require_moderator();
  RETURN QUERY
  SELECT
    f.id,
    f.restaurant_key,
    f.city_key,
    f.restaurant_name,
    f.city,
    f.rating_count,
    f.window_started_at,
    f.created_at
  FROM public.score_abuse_flags f
  WHERE f.status = 'pending'
  ORDER BY f.created_at DESC, f.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_open_score_flags(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_open_score_flags(integer, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_score_flag(
  p_flag_id uuid,
  p_decision text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  flag_city text;
BEGIN
  PERFORM public.require_moderator();
  IF p_decision IS DISTINCT FROM 'cleared' AND p_decision IS DISTINCT FROM 'confirmed' THEN
    RAISE EXCEPTION 'invalid score flag decision';
  END IF;

  UPDATE public.score_abuse_flags
  SET
    status = p_decision,
    reviewed_at = now(),
    reviewed_by = auth.uid()
  WHERE id = p_flag_id
    AND status = 'pending'
  RETURNING city_key INTO flag_city;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Score flag not found';
  END IF;

  PERFORM set_config('app.score_flag_write', 'on', true);
  IF p_decision = 'cleared' THEN
    UPDATE public.meal_ratings
    SET score_excluded = false
    WHERE score_flag_id = p_flag_id;
    PERFORM public.record_moderation_action(
      auth.uid(),
      'score_clear',
      'score_flag',
      p_flag_id,
      'Cleared rating burst'
    );
  ELSE
    UPDATE public.meal_ratings
    SET score_excluded = true
    WHERE score_flag_id = p_flag_id;
    PERFORM public.record_moderation_action(
      auth.uid(),
      'score_confirm',
      'score_flag',
      p_flag_id,
      'Confirmed rating burst'
    );
  END IF;
  PERFORM set_config('app.score_flag_write', 'off', true);

  PERFORM public.refresh_bitter_scores(ARRAY[COALESCE(flag_city, '')]);
END;
$$;

REVOKE ALL ON FUNCTION public.review_score_flag(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_score_flag(uuid, text) TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.list_moderation_actions(
  p_action TEXT DEFAULT NULL,
  p_target_type TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 20,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  id UUID,
  actor_id UUID,
  actor_name TEXT,
  action TEXT,
  target_type TEXT,
  target_id UUID,
  target_preview TEXT,
  target_author_id UUID,
  restaurant_name TEXT,
  restaurant_city TEXT,
  target_available BOOLEAN,
  reason TEXT,
  created_at TIMESTAMPTZ,
  automatic BOOLEAN,
  actor_deleted BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_action TEXT := NULLIF(btrim(COALESCE(p_action, '')), '');
  v_target TEXT := NULLIF(btrim(COALESCE(p_target_type, '')), '');
BEGIN
  PERFORM public.require_moderator();

  IF v_action IS NOT NULL AND v_action NOT IN (
    'hide', 'unhide', 'role_grant', 'role_revoke', 'appeal_uphold', 'appeal_restore',
    'score_flag', 'score_clear', 'score_confirm'
  ) THEN
    RAISE EXCEPTION 'Unknown moderation action';
  END IF;
  IF v_target IS NOT NULL AND v_target NOT IN (
    'post', 'comment', 'review', 'user', 'appeal', 'score_flag'
  ) THEN
    RAISE EXCEPTION 'Unknown report target';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.actor_id,
    CASE
      WHEN a.actor_id IS NULL THEN NULL
      ELSE (
        SELECT COALESCE(NULLIF(btrim(u.display_name), ''), u.username)
        FROM public.users u
        WHERE u.id = a.actor_id
      )
    END,
    a.action,
    a.target_type,
    a.target_id,
    CASE a.target_type
      WHEN 'post' THEN public.content_target_preview('post', a.target_id)
      WHEN 'comment' THEN public.content_target_preview('comment', a.target_id)
      WHEN 'review' THEN public.content_target_preview('review', a.target_id)
      WHEN 'user' THEN (
        SELECT COALESCE(NULLIF(btrim(u.display_name), ''), u.username)
        FROM public.users u
        WHERE u.id = a.target_id
      )
      WHEN 'appeal' THEN (
        SELECT public.content_target_preview(ap.target_type, ap.target_id)
        FROM public.content_appeals ap
        WHERE ap.id = a.target_id
      )
      WHEN 'score_flag' THEN (
        SELECT COALESCE(NULLIF(f.restaurant_name, ''), f.restaurant_key)
        FROM public.score_abuse_flags f
        WHERE f.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'post' THEN (SELECT p.user_id FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'comment' THEN (SELECT c.user_id FROM public.post_comments c WHERE c.id = a.target_id)
      WHEN 'review' THEN (SELECT v.user_id FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'user' THEN a.target_id
      WHEN 'appeal' THEN (SELECT ap.author_id FROM public.content_appeals ap WHERE ap.id = a.target_id)
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'review' THEN (SELECT v.restaurant_name FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'post' THEN (SELECT p.restaurant_name FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'score_flag' THEN (
        SELECT f.restaurant_name FROM public.score_abuse_flags f WHERE f.id = a.target_id
      )
      WHEN 'appeal' THEN (
        SELECT COALESCE(v.restaurant_name, p.restaurant_name)
        FROM public.content_appeals ap
        LEFT JOIN public.restaurant_reviews v
          ON ap.target_type = 'review' AND v.id = ap.target_id
        LEFT JOIN public.posts p
          ON ap.target_type = 'post' AND p.id = ap.target_id
        WHERE ap.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'review' THEN (SELECT v.city FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'post' THEN (SELECT p.city FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'score_flag' THEN (
        SELECT f.city FROM public.score_abuse_flags f WHERE f.id = a.target_id
      )
      ELSE NULL
    END,
    CASE a.target_type
      WHEN 'post' THEN EXISTS (SELECT 1 FROM public.posts p WHERE p.id = a.target_id)
      WHEN 'comment' THEN EXISTS (SELECT 1 FROM public.post_comments c WHERE c.id = a.target_id)
      WHEN 'review' THEN EXISTS (SELECT 1 FROM public.restaurant_reviews v WHERE v.id = a.target_id)
      WHEN 'user' THEN EXISTS (SELECT 1 FROM public.users u WHERE u.id = a.target_id)
      WHEN 'appeal' THEN EXISTS (SELECT 1 FROM public.content_appeals ap WHERE ap.id = a.target_id)
      WHEN 'score_flag' THEN EXISTS (SELECT 1 FROM public.score_abuse_flags f WHERE f.id = a.target_id)
      ELSE false
    END,
    a.reason,
    a.created_at,
    a.automatic,
    a.actor_deleted
  FROM public.moderation_actions a
  WHERE (v_action IS NULL OR a.action = v_action)
    AND (v_target IS NULL OR a.target_type = v_target)
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_moderation_actions(TEXT, TEXT, INTEGER, INTEGER) TO authenticated, service_role;
