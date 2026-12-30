/*
  Per-kind push toggles and quiet hours.

  In-app category toggles stay as they are. Push defaults on for saved
  restaurant and dish changes and for friends' Go verdicts, and off for
  likes, comments, follows, score trends, and budget reminders.
  Moderation and account-security pushes stay on. Quiet hours default
  to 22:00-08:00 in the diner's users.time_zone.
*/

ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS push_likes BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS push_comments BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS push_follows BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS push_go_verdicts BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS push_bitter_trends BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS push_budget_reminders BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS push_saved_changes BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS quiet_hours_start TIME NOT NULL DEFAULT '22:00',
  ADD COLUMN IF NOT EXISTS quiet_hours_end TIME NOT NULL DEFAULT '08:00';

CREATE OR REPLACE FUNCTION public.default_notification_preferences(p_user uuid)
RETURNS public.notification_preferences
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  prefs public.notification_preferences;
BEGIN
  prefs.user_id := p_user;
  prefs.likes := true;
  prefs.comments := true;
  prefs.follows := true;
  prefs.go_verdicts := true;
  prefs.bitter_trends := true;
  prefs.budget_reminders := true;
  prefs.updated_at := now();
  prefs.saved_changes := true;
  prefs.push_likes := false;
  prefs.push_comments := false;
  prefs.push_follows := false;
  prefs.push_go_verdicts := true;
  prefs.push_bitter_trends := false;
  prefs.push_budget_reminders := false;
  prefs.push_saved_changes := true;
  prefs.quiet_hours_enabled := true;
  prefs.quiet_hours_start := '22:00';
  prefs.quiet_hours_end := '08:00';
  RETURN prefs;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_my_push_preferences(
  p_push_likes boolean,
  p_push_comments boolean,
  p_push_follows boolean,
  p_push_go_verdicts boolean,
  p_push_bitter_trends boolean,
  p_push_budget_reminders boolean,
  p_push_saved_changes boolean,
  p_quiet_hours_enabled boolean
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
  IF p_push_likes IS NULL OR p_push_comments IS NULL OR p_push_follows IS NULL
     OR p_push_go_verdicts IS NULL OR p_push_bitter_trends IS NULL
     OR p_push_budget_reminders IS NULL OR p_push_saved_changes IS NULL
     OR p_quiet_hours_enabled IS NULL THEN
    RAISE EXCEPTION 'push preference required';
  END IF;

  INSERT INTO public.notification_preferences (
    user_id, likes, comments, follows, go_verdicts, bitter_trends,
    budget_reminders, saved_changes, push_likes, push_comments, push_follows,
    push_go_verdicts, push_bitter_trends, push_budget_reminders,
    push_saved_changes, quiet_hours_enabled, updated_at
  ) VALUES (
    diner, true, true, true, true, true, true, true,
    p_push_likes, p_push_comments, p_push_follows, p_push_go_verdicts,
    p_push_bitter_trends, p_push_budget_reminders, p_push_saved_changes,
    p_quiet_hours_enabled, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    push_likes = EXCLUDED.push_likes,
    push_comments = EXCLUDED.push_comments,
    push_follows = EXCLUDED.push_follows,
    push_go_verdicts = EXCLUDED.push_go_verdicts,
    push_bitter_trends = EXCLUDED.push_bitter_trends,
    push_budget_reminders = EXCLUDED.push_budget_reminders,
    push_saved_changes = EXCLUDED.push_saved_changes,
    quiet_hours_enabled = EXCLUDED.quiet_hours_enabled,
    updated_at = now();

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = diner;
  RETURN prefs;
END;
$$;

CREATE OR REPLACE FUNCTION public.push_kind_enabled(p_user uuid, p_kind text)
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
    prefs := public.default_notification_preferences(p_user);
  END IF;

  IF p_kind = 'like' THEN
    RETURN prefs.push_likes;
  ELSIF p_kind = 'comment' THEN
    RETURN prefs.push_comments;
  ELSIF p_kind = 'follow' THEN
    RETURN prefs.push_follows;
  ELSIF p_kind = 'go_verdict' THEN
    RETURN prefs.push_go_verdicts;
  ELSIF p_kind = 'bitter_trend' THEN
    RETURN prefs.push_bitter_trends AND prefs.push_saved_changes;
  ELSIF p_kind IN ('dish_trend', 'saved_price_change') THEN
    RETURN prefs.push_saved_changes;
  ELSIF p_kind = 'budget_reminder' THEN
    RETURN prefs.push_budget_reminders;
  END IF;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.diner_in_quiet_hours(p_user uuid, p_at timestamptz DEFAULT now())
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  prefs public.notification_preferences;
  zone text;
  local_ts timestamp;
  local_t time;
BEGIN
  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = p_user;
  IF NOT FOUND THEN
    prefs := public.default_notification_preferences(p_user);
  END IF;
  IF NOT prefs.quiet_hours_enabled THEN
    RETURN false;
  END IF;

  SELECT COALESCE(NULLIF(btrim(u.time_zone), ''), 'UTC') INTO zone
  FROM public.users u
  WHERE u.id = p_user;
  IF zone IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = zone) THEN
    zone := 'UTC';
  END IF;

  local_ts := p_at AT TIME ZONE zone;
  local_t := local_ts::time;

  IF prefs.quiet_hours_start = prefs.quiet_hours_end THEN
    RETURN false;
  END IF;
  IF prefs.quiet_hours_start < prefs.quiet_hours_end THEN
    RETURN local_t >= prefs.quiet_hours_start AND local_t < prefs.quiet_hours_end;
  END IF;
  RETURN local_t >= prefs.quiet_hours_start OR local_t < prefs.quiet_hours_end;
END;
$$;

CREATE OR REPLACE FUNCTION public.quiet_hours_end_at(p_user uuid, p_at timestamptz DEFAULT now())
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  prefs public.notification_preferences;
  zone text;
  local_ts timestamp;
  end_local timestamp;
BEGIN
  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = p_user;
  IF NOT FOUND THEN
    prefs := public.default_notification_preferences(p_user);
  END IF;

  SELECT COALESCE(NULLIF(btrim(u.time_zone), ''), 'UTC') INTO zone
  FROM public.users u
  WHERE u.id = p_user;
  IF zone IS NULL OR NOT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = zone) THEN
    zone := 'UTC';
  END IF;

  local_ts := p_at AT TIME ZONE zone;
  end_local := date_trunc('day', local_ts) + prefs.quiet_hours_end;
  IF prefs.quiet_hours_start > prefs.quiet_hours_end THEN
    IF local_ts::time >= prefs.quiet_hours_start THEN
      end_local := end_local + interval '1 day';
    END IF;
  ELSIF end_local <= local_ts THEN
    end_local := end_local + interval '1 day';
  END IF;
  RETURN end_local AT TIME ZONE zone;
END;
$$;

REVOKE ALL ON FUNCTION public.default_notification_preferences(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_my_push_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.push_kind_enabled(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.diner_in_quiet_hours(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quiet_hours_end_at(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.default_notification_preferences(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_my_push_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.push_kind_enabled(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.diner_in_quiet_hours(uuid, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.quiet_hours_end_at(uuid, timestamptz) TO service_role;
