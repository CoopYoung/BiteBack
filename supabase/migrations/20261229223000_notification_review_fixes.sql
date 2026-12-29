/*
  Review fixes for notification preferences and cleanup.
*/

CREATE INDEX IF NOT EXISTS restaurant_favorites_restaurant_key_idx
  ON public.restaurant_favorites (restaurant_key, created_at DESC, user_id);

CREATE INDEX IF NOT EXISTS notification_dedupe_actor_key_idx
  ON public.notification_dedupe (actor_key);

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

-- Keep the 24-hour window for notifications created before this upgrade.
INSERT INTO public.notification_dedupe (user_id, actor_key, kind, target_key, last_notified_at)
SELECT
  n.user_id,
  COALESCE(n.actor_id::text, 'system'),
  n.kind,
  public.notification_target_key(
    n.kind,
    n.post_id,
    COALESCE(n.restaurant_name, p.restaurant_name),
    COALESCE(n.city, p.city)
  ),
  max(n.created_at)
FROM public.notifications n
LEFT JOIN public.posts p ON p.id = n.post_id
WHERE n.created_at > now() - interval '24 hours'
  AND n.kind IN ('like', 'comment', 'follow', 'go_verdict', 'bitter_trend', 'budget_reminder')
GROUP BY 1, 2, 3, 4
ON CONFLICT (user_id, actor_key, kind, target_key)
DO UPDATE SET last_notified_at = GREATEST(
  public.notification_dedupe.last_notified_at,
  EXCLUDED.last_notified_at
);

-- actor_key is text, so deleting an actor needs an explicit cleanup.
CREATE OR REPLACE FUNCTION public.clear_deleted_actor_notification_dedupe()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.notification_dedupe WHERE actor_key = OLD.id::text;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS clear_deleted_actor_notification_dedupe ON public.users;
CREATE TRIGGER clear_deleted_actor_notification_dedupe
  AFTER DELETE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_deleted_actor_notification_dedupe();

-- The normal refresh deletes and reinserts scores for the affected cities.
-- Other cities are updated in place and still use the notify_bitter_trend trigger.

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  previous jsonb;
  cities text[];
  change record;
  fav record;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(872314, 1);

  IF p_city_keys IS NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(s.restaurant_key, s.city_key, s.band)), '[]'::jsonb)
    INTO previous
    FROM public.restaurant_bitter_scores s
    WHERE EXISTS (
      SELECT 1 FROM public.restaurant_favorites f
      WHERE f.restaurant_key = s.restaurant_key
    );
  ELSE
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;

    SELECT COALESCE(jsonb_agg(jsonb_build_array(s.restaurant_key, s.city_key, s.band)), '[]'::jsonb)
    INTO previous
    FROM public.restaurant_bitter_scores s
    WHERE s.city_key = ANY (cities)
      AND EXISTS (
        SELECT 1 FROM public.restaurant_favorites f
        WHERE f.restaurant_key = s.restaurant_key
      );
  END IF;

  PERFORM public.refresh_bitter_scores_compute(p_city_keys);
  PERFORM public.snapshot_bitter_score_weeks(p_city_keys);

  FOR change IN
    SELECT s.restaurant_key, s.restaurant_name, s.city
    FROM jsonb_array_elements(previous) AS old(value)
    JOIN public.restaurant_bitter_scores s
      ON s.restaurant_key = old.value ->> 0
     AND s.city_key = old.value ->> 1
    WHERE s.band IS DISTINCT FROM old.value ->> 2
  LOOP
    FOR fav IN
      SELECT f.user_id
      FROM public.restaurant_favorites f
      WHERE f.restaurant_key = change.restaurant_key
        AND NOT public.is_user_hidden(f.user_id)
        AND public.notification_kind_enabled(f.user_id, 'bitter_trend')
      ORDER BY f.created_at DESC, f.user_id
      LIMIT 500
    LOOP
      PERFORM public.try_insert_notification(
        fav.user_id,
        NULL,
        'bitter_trend',
        NULL,
        change.restaurant_name,
        change.city
      );
    END LOOP;
  END LOOP;
END;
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
    n.reason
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
    AND (n.kind IN ('moderation','account_security','content_hidden','content_unhidden','appeal_upheld','appeal_restored') OR public.notification_visible_to_owner(n.actor_id, diner));

  RETURN COALESCE(unread, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.clear_deleted_actor_notification_dedupe() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_deleted_actor_notification_dedupe() TO service_role;
REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;
