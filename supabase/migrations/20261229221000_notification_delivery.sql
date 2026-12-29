/*
  Server-side notification delivery: preferences, 24-hour dedupe,
  hidden authors, and blocks.

  try_insert_notification is the only insert path. A disabled category
  is never stored. The same actor, action, and target writes at most
  one row in 24 hours, even if an unread alert was removed by undoing
  the like or follow. Hidden actors, hidden recipients, and blocks skip
  the insert. list_my_notifications and unread_notification_count apply
  the same visibility rules when the diner reads the list.

  A scored receipt that puts projected monthly spend over the diner's
  budget writes one budget reminder. A Bitter Scale band change notifies
  diners who saved that restaurant, capped and limited to that row.
*/

CREATE TABLE IF NOT EXISTS public.notification_dedupe (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  actor_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_key TEXT NOT NULL,
  last_notified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, actor_key, kind, target_key)
);

ALTER TABLE public.notification_dedupe ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_dedupe FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.notification_dedupe TO service_role;

CREATE INDEX IF NOT EXISTS notification_dedupe_last_notified_idx
  ON public.notification_dedupe (last_notified_at);

CREATE OR REPLACE FUNCTION public.notification_target_key(
  p_kind text,
  p_post_id uuid,
  p_restaurant_name text,
  p_city text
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
    ELSE COALESCE(p_post_id::text, '')
  END;
$$;

CREATE OR REPLACE FUNCTION public.diners_block_each_other(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_a IS NOT NULL AND p_b IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.user_blocks b
    WHERE (b.blocker_id = p_a AND b.blocked_id = p_b)
       OR (b.blocker_id = p_b AND b.blocked_id = p_a)
  );
$$;

CREATE OR REPLACE FUNCTION public.try_insert_notification(
  p_user_id uuid,
  p_actor_id uuid,
  p_kind text,
  p_post_id uuid,
  p_restaurant_name text DEFAULT NULL,
  p_city text DEFAULT NULL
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
  v_target_key := public.notification_target_key(p_kind, p_post_id, p_restaurant_name, p_city);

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
  IF p_post_id IS NOT NULL AND (place IS NULL OR place_city IS NULL) THEN
    SELECT
      COALESCE(place, NULLIF(btrim(p.restaurant_name), '')),
      COALESCE(place_city, NULLIF(btrim(p.city), ''))
    INTO place, place_city
    FROM public.posts p
    WHERE p.id = p_post_id;
  END IF;

  INSERT INTO public.notifications (
    user_id, actor_id, kind, post_id, restaurant_name, city
  ) VALUES (
    p_user_id, p_actor_id, p_kind, p_post_id, place, place_city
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

CREATE OR REPLACE FUNCTION public.notify_post_like()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  owner UUID;
BEGIN
  SELECT user_id INTO owner FROM public.posts WHERE id = NEW.post_id;
  IF owner IS NOT NULL THEN
    PERFORM public.try_insert_notification(owner, NEW.user_id, 'like', NEW.post_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_post_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  owner UUID;
BEGIN
  SELECT user_id INTO owner FROM public.posts WHERE id = NEW.post_id;
  IF owner IS NOT NULL THEN
    PERFORM public.try_insert_notification(owner, NEW.user_id, 'comment', NEW.post_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_follow()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.try_insert_notification(NEW.following_id, NEW.follower_id, 'follow', NULL);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_go_verdict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  follower RECORD;
  claimed INTEGER;
BEGIN
  IF NEW.verdict IS DISTINCT FROM 'go' THEN
    RETURN NEW;
  END IF;
  IF NEW.hidden_at IS NOT NULL OR public.is_user_hidden(NEW.user_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.verdict = 'go' THEN
    RETURN NEW;
  END IF;
  IF NEW.city_key IS NULL OR NEW.city_key = '' THEN
    RETURN NEW;
  END IF;

  FOR follower IN
    SELECT u.id AS user_id
    FROM public.user_follows f
    JOIN public.users u ON u.id = f.follower_id
    WHERE f.following_id = NEW.user_id
      AND f.follower_id <> NEW.user_id
      AND public.city_key(u.city) = NEW.city_key
      AND NOT public.is_user_hidden(u.id)
      AND NOT public.diners_block_each_other(f.follower_id, NEW.user_id)
    ORDER BY f.created_at DESC, f.follower_id
    LIMIT public.go_verdict_notify_fanout()
  LOOP
    INSERT INTO public.go_verdict_notices (user_id, post_id)
    VALUES (follower.user_id, NEW.id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS claimed = ROW_COUNT;
    IF claimed > 0 THEN
      PERFORM public.try_insert_notification(
        follower.user_id,
        NEW.user_id,
        'go_verdict',
        NEW.id,
        NEW.restaurant_name,
        NEW.city
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_budget_reminder()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  zone text;
  local_today date;
  month_start date;
  next_month date;
  month_length integer;
  elapsed integer;
  budget numeric;
  spent numeric := 0;
  projected numeric := 0;
BEGIN
  IF NEW.total IS NULL OR NEW.total <= 0 THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.total IS NOT NULL AND OLD.total > 0 THEN
    RETURN NEW;
  END IF;

  SELECT monthly_amount INTO budget
  FROM public.user_budgets
  WHERE user_id = NEW.user_id;
  IF budget IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(time_zone, ''), 'UTC') INTO zone
  FROM public.users
  WHERE id = NEW.user_id;
  zone := COALESCE(zone, 'UTC');
  local_today := (now() AT TIME ZONE zone)::date;
  month_start := date_trunc('month', local_today)::date;
  next_month := (month_start + INTERVAL '1 month')::date;
  month_length := (next_month - month_start);
  elapsed := EXTRACT(DAY FROM local_today)::integer;

  SELECT COALESCE(SUM(r.total), 0) INTO spent
  FROM public.receipts r
  WHERE r.user_id = NEW.user_id
    AND r.total > 0
    AND COALESCE(r.receipt_date, (r.created_at AT TIME ZONE zone)::date) >= month_start
    AND COALESCE(r.receipt_date, (r.created_at AT TIME ZONE zone)::date) < next_month;

  IF elapsed > 0 AND month_length > 0 AND spent > 0 THEN
    IF elapsed >= month_length THEN
      projected := spent;
    ELSE
      projected := (spent / elapsed) * month_length;
    END IF;
  END IF;

  IF projected > budget THEN
    PERFORM public.try_insert_notification(
      NEW.user_id,
      NULL,
      'budget_reminder',
      NULL
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_budget_reminder_insert ON public.receipts;
CREATE TRIGGER notify_budget_reminder_insert
  AFTER INSERT ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_budget_reminder();

DROP TRIGGER IF EXISTS notify_budget_reminder_update ON public.receipts;
CREATE TRIGGER notify_budget_reminder_update
  AFTER UPDATE OF total ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_budget_reminder();

CREATE OR REPLACE FUNCTION public.notify_bitter_trend()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  fav RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.band IS NOT DISTINCT FROM NEW.band THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;

  FOR fav IN
    SELECT f.user_id
    FROM public.restaurant_favorites f
    WHERE f.restaurant_key = NEW.restaurant_key
      AND NOT public.is_user_hidden(f.user_id)
    ORDER BY f.created_at DESC, f.user_id
    LIMIT 500
  LOOP
    PERFORM public.try_insert_notification(
      fav.user_id,
      NULL,
      'bitter_trend',
      NULL,
      NEW.restaurant_name,
      NEW.city
    );
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_bitter_trend ON public.restaurant_bitter_scores;
CREATE TRIGGER notify_bitter_trend
  AFTER UPDATE OF band ON public.restaurant_bitter_scores
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_bitter_trend();

CREATE OR REPLACE FUNCTION public.notification_visible_to_owner(p_actor uuid, p_owner uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (p_actor IS NULL OR NOT public.is_user_hidden(p_actor))
    AND NOT public.diners_block_each_other(p_owner, p_actor);
$$;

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
  reason text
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
    n.reason
  FROM public.notifications n
  LEFT JOIN public.users u ON u.id = n.actor_id
  LEFT JOIN public.posts p ON p.id = n.post_id
  WHERE n.user_id = diner
    AND public.notification_visible_to_owner(n.actor_id, diner)
    AND (
      p_cursor_created_at IS NULL
      OR n.created_at < p_cursor_created_at
      OR (n.created_at = p_cursor_created_at AND n.id < p_cursor_id)
    )
  ORDER BY n.created_at DESC, n.id DESC
  LIMIT row_limit;
END;
$$;

CREATE OR REPLACE FUNCTION public.unread_notification_count()
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  unread integer;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT COUNT(*)::integer INTO unread
  FROM public.notifications n
  WHERE n.user_id = diner
    AND n.read_at IS NULL
    AND public.notification_visible_to_owner(n.actor_id, diner);

  RETURN COALESCE(unread, 0);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  updated integer;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  UPDATE public.notifications
  SET read_at = now()
  WHERE user_id = diner
    AND read_at IS NULL;
  GET DIAGNOSTICS updated = ROW_COUNT;
  RETURN updated;
END;
$$;

REVOKE ALL ON FUNCTION public.notification_target_key(text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.diners_block_each_other(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.try_insert_notification(uuid, uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_post_like() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_post_comment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_follow() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_go_verdict() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_budget_reminder() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_bitter_trend() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notification_visible_to_owner(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_my_notifications(integer, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unread_notification_count() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_all_notifications_read() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.notification_target_key(text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.diners_block_each_other(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.try_insert_notification(uuid, uuid, text, uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_post_like() TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_post_comment() TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_follow() TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_go_verdict() TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_budget_reminder() TO service_role;
GRANT EXECUTE ON FUNCTION public.notify_bitter_trend() TO service_role;
GRANT EXECUTE ON FUNCTION public.notification_visible_to_owner(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_my_notifications(integer, timestamptz, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unread_notification_count() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_all_notifications_read() TO authenticated, service_role;
