/*
  Operations health for moderators and admins.

  ops_job_runs stores the last successful cleanup of app errors and read
  notifications. receipt_scan_refunds records a refunded provider failure
  because refund_receipt_scan deletes the charged scan event.

  get_ops_health(p_days) is SECURITY DEFINER, pins search_path, and
  returns aggregate counts only. It never returns user ids, stacks, or
  private profile columns. EXECUTE is granted to authenticated. The
  function raises permission denied unless the caller is a moderator or
  admin.

  user_roles.role may be moderator or admin. is_moderator() is true for
  both, so admins can open the existing moderation screens.
*/

ALTER TABLE public.user_roles
  DROP CONSTRAINT IF EXISTS user_roles_role_check;
ALTER TABLE public.user_roles
  ADD CONSTRAINT user_roles_role_check
  CHECK (role IN ('moderator', 'admin'));

CREATE OR REPLACE FUNCTION public.is_moderator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role IN ('moderator', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_moderator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_moderator() TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.ops_job_runs (
  job_name TEXT PRIMARY KEY,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rows_affected INTEGER NOT NULL DEFAULT 0 CHECK (rows_affected >= 0),
  CONSTRAINT ops_job_runs_name_len CHECK (char_length(job_name) BETWEEN 1 AND 64)
);

ALTER TABLE public.ops_job_runs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ops_job_runs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ops_job_runs TO service_role;

CREATE TABLE IF NOT EXISTS public.receipt_scan_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS receipt_scan_refunds_created_idx
  ON public.receipt_scan_refunds (created_at DESC);

ALTER TABLE public.receipt_scan_refunds ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.receipt_scan_refunds FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.receipt_scan_refunds TO service_role;

CREATE INDEX IF NOT EXISTS receipt_scan_cache_created_idx
  ON public.receipt_scan_cache (created_at DESC);

CREATE INDEX IF NOT EXISTS data_export_events_created_idx
  ON public.data_export_events (created_at DESC);

CREATE OR REPLACE FUNCTION public.record_ops_job_run(
  p_job_name text,
  p_rows_affected integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  job text := left(btrim(COALESCE(p_job_name, '')), 64);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'record_ops_job_run is limited to service_role';
  END IF;
  IF job = '' THEN
    RAISE EXCEPTION 'missing job name';
  END IF;

  INSERT INTO public.ops_job_runs (job_name, ran_at, rows_affected)
  VALUES (job, now(), GREATEST(COALESCE(p_rows_affected, 0), 0))
  ON CONFLICT (job_name) DO UPDATE
  SET ran_at = EXCLUDED.ran_at,
      rows_affected = EXCLUDED.rows_affected;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ops_job_run(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ops_job_run(text, integer) TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_app_errors()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  removed INT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'cleanup_app_errors is limited to service_role';
  END IF;

  DELETE FROM public.app_errors
  WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS removed = ROW_COUNT;

  DELETE FROM public.app_error_events
  WHERE created_at < now() - interval '30 days';

  PERFORM public.record_ops_job_run('cleanup_app_errors', removed);
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_app_errors() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_app_errors() TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_read_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  removed integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'cleanup_read_notifications is limited to service_role';
  END IF;

  DELETE FROM public.notifications
  WHERE read_at IS NOT NULL
    AND read_at < now() - interval '90 days';
  GET DIAGNOSTICS removed = ROW_COUNT;

  DELETE FROM public.notification_dedupe
  WHERE last_notified_at < now() - interval '90 days';

  PERFORM public.record_ops_job_run('cleanup_read_notifications', removed);
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_read_notifications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_read_notifications() TO service_role;

CREATE OR REPLACE FUNCTION public.refund_receipt_scan(p_user_id uuid)
RETURNS TABLE (
  refunded BOOLEAN,
  scans_used INTEGER,
  scans_remaining INTEGER,
  daily_cap INTEGER,
  tier TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  settings public.scan_quota_settings;
  user_tier TEXT;
  cap INTEGER;
  used INTEGER;
  event_id UUID;
  today DATE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'refund_receipt_scan is limited to service_role';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'missing user';
  END IF;

  today := (timezone('utc', now()))::date;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(p_user_id::text),
    pg_catalog.hashtext('receipt_scan')
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('global'),
    pg_catalog.hashtext('receipt_scan_global')
  );

  SELECT id INTO event_id
  FROM public.receipt_scan_events
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('day', timezone('utc', now()))
  ORDER BY created_at DESC, id DESC
  LIMIT 1
  FOR UPDATE;

  IF event_id IS NULL THEN
    refunded := false;
  ELSE
    DELETE FROM public.receipt_scan_events WHERE id = event_id;
    UPDATE public.receipt_scan_global_daily
    SET scan_count = GREATEST(scan_count - 1, 0)
    WHERE day = today;
    INSERT INTO public.receipt_scan_refunds (user_id) VALUES (p_user_id);
    refunded := true;
  END IF;

  SELECT * INTO settings FROM public.scan_quota_caps();
  IF settings.id IS NULL THEN
    settings.free_daily_cap := 10;
    settings.premium_daily_cap := 100;
    settings.global_daily_cap := 2000;
  END IF;

  user_tier := public.scan_tier_for_user(p_user_id);
  cap := CASE WHEN user_tier = 'premium' THEN settings.premium_daily_cap ELSE settings.free_daily_cap END;

  SELECT count(*)::INTEGER INTO used
  FROM public.receipt_scan_events
  WHERE user_id = p_user_id
    AND created_at >= date_trunc('day', timezone('utc', now()));

  scans_used := used;
  daily_cap := cap;
  scans_remaining := GREATEST(cap - used, 0);
  tier := user_tier;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.refund_receipt_scan(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_receipt_scan(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.ops_health_redact(p_message text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT left(
    regexp_replace(
      regexp_replace(
        COALESCE(p_message, ''),
        '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',
        '[redacted]',
        'gi'
      ),
      '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',
      '[redacted]',
      'gi'
    ),
    80
  );
$$;

REVOKE ALL ON FUNCTION public.ops_health_redact(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_health_redact(text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_ops_health(p_days integer DEFAULT 7)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  days integer;
  window_start timestamptz;
  today date;
  settings public.scan_quota_settings;
  global_used integer;
  errors_by_day jsonb;
  top_errors jsonb;
  scans_by_day jsonb;
  exports_by_day jsonb;
  last_error_cleanup timestamptz;
  last_notification_cleanup timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_moderator() THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;

  days := CASE
    WHEN p_days IN (1, 7, 30) THEN p_days
    ELSE 7
  END;

  today := (timezone('utc', now()))::date;
  IF days = 1 THEN
    window_start := now() - interval '24 hours';
  ELSE
    window_start := ((today - (days - 1))::timestamp AT TIME ZONE 'utc');
  END IF;

  SELECT * INTO settings FROM public.scan_quota_caps();
  IF settings.id IS NULL THEN
    settings.free_daily_cap := 10;
    settings.premium_daily_cap := 100;
    settings.global_daily_cap := 2000;
  END IF;

  SELECT COALESCE(scan_count, 0) INTO global_used
  FROM public.receipt_scan_global_daily
  WHERE day = today;
  IF global_used IS NULL THEN
    global_used := 0;
  END IF;

  SELECT COALESCE(jsonb_agg(row_to_json(daily)::jsonb ORDER BY daily.day), '[]'::jsonb)
  INTO errors_by_day
  FROM (
    SELECT
      series.day::text AS day,
      COUNT(err.id)::integer AS count
    FROM generate_series(
      (window_start AT TIME ZONE 'utc')::date,
      today,
      interval '1 day'
    ) AS series(day)
    LEFT JOIN public.app_errors err
      ON (err.created_at AT TIME ZONE 'utc')::date = series.day::date
     AND err.created_at >= window_start
    GROUP BY series.day
  ) daily;

  SELECT COALESCE(jsonb_agg(row_to_json(top)::jsonb ORDER BY top.count DESC, top.fingerprint), '[]'::jsonb)
  INTO top_errors
  FROM (
    SELECT
      md5(public.ops_health_redact(err.message)) AS fingerprint,
      public.ops_health_redact(err.message) AS message,
      COUNT(*)::integer AS count
    FROM public.app_errors err
    WHERE err.created_at >= window_start
    GROUP BY 1, 2
    ORDER BY COUNT(*) DESC, 1
    LIMIT 10
  ) top;

  SELECT COALESCE(jsonb_agg(row_to_json(daily)::jsonb ORDER BY daily.day), '[]'::jsonb)
  INTO scans_by_day
  FROM (
    SELECT
      series.day::text AS day,
      COALESCE(fresh.fresh_scans, 0)::integer AS fresh_scans,
      COALESCE(cached.cached_scans, 0)::integer AS cached_scans,
      COALESCE(refunded.refunded_scans, 0)::integer AS refunded_scans,
      COALESCE(limited.users_at_limit, 0)::integer AS users_at_limit
    FROM generate_series(
      (window_start AT TIME ZONE 'utc')::date,
      today,
      interval '1 day'
    ) AS series(day)
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'utc')::date AS day, COUNT(*)::integer AS fresh_scans
      FROM public.receipt_scan_events
      WHERE created_at >= window_start
      GROUP BY 1
    ) fresh ON fresh.day = series.day::date
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'utc')::date AS day, COUNT(*)::integer AS cached_scans
      FROM public.receipt_scan_cache
      WHERE created_at >= window_start
      GROUP BY 1
    ) cached ON cached.day = series.day::date
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'utc')::date AS day, COUNT(*)::integer AS refunded_scans
      FROM public.receipt_scan_refunds
      WHERE created_at >= window_start
      GROUP BY 1
    ) refunded ON refunded.day = series.day::date
    LEFT JOIN (
      SELECT usage.day, COUNT(*)::integer AS users_at_limit
      FROM (
        SELECT
          (e.created_at AT TIME ZONE 'utc')::date AS day,
          e.user_id,
          COUNT(*)::integer AS used
        FROM public.receipt_scan_events e
        WHERE e.created_at >= window_start
        GROUP BY 1, 2
      ) usage
      JOIN public.users u ON u.id = usage.user_id
      WHERE usage.used >= CASE
        WHEN COALESCE(u.is_premium, false) THEN settings.premium_daily_cap
        ELSE settings.free_daily_cap
      END
      GROUP BY usage.day
    ) limited ON limited.day = series.day::date
  ) daily;

  SELECT COALESCE(jsonb_agg(row_to_json(daily)::jsonb ORDER BY daily.day), '[]'::jsonb)
  INTO exports_by_day
  FROM (
    SELECT
      series.day::text AS day,
      COUNT(evt.id)::integer AS count
    FROM generate_series(
      (window_start AT TIME ZONE 'utc')::date,
      today,
      interval '1 day'
    ) AS series(day)
    LEFT JOIN public.data_export_events evt
      ON (evt.created_at AT TIME ZONE 'utc')::date = series.day::date
     AND evt.created_at >= window_start
    GROUP BY series.day
  ) daily;

  SELECT ran_at INTO last_error_cleanup
  FROM public.ops_job_runs
  WHERE job_name = 'cleanup_app_errors';

  SELECT ran_at INTO last_notification_cleanup
  FROM public.ops_job_runs
  WHERE job_name = 'cleanup_read_notifications';

  RETURN jsonb_build_object(
    'days', days,
    'errors_by_day', errors_by_day,
    'top_errors', top_errors,
    'scans_by_day', scans_by_day,
    'global_scans_today', global_used,
    'global_scan_cap', settings.global_daily_cap,
    'open_reports', (
      SELECT COUNT(*)::integer
      FROM (
        SELECT 1
        FROM public.content_reports
        WHERE status = 'open'
        GROUP BY target_type, target_id
      ) grouped
    ),
    'pending_appeals', (
      SELECT COUNT(*)::integer
      FROM public.content_appeals
      WHERE status = 'open'
    ),
    'pending_score_flags', (
      SELECT COUNT(*)::integer
      FROM public.score_abuse_flags
      WHERE status = 'pending'
    ),
    'auto_hidden_items', (
      SELECT (
        (SELECT COUNT(*) FROM public.posts WHERE hidden_at IS NOT NULL)
        + (SELECT COUNT(*) FROM public.post_comments WHERE hidden_at IS NOT NULL)
        + (SELECT COUNT(*) FROM public.restaurant_reviews WHERE hidden_at IS NOT NULL)
        + (SELECT COUNT(*) FROM public.users WHERE hidden_at IS NOT NULL)
      )::integer
    ),
    'exports_by_day', exports_by_day,
    'last_cleanup_app_errors', last_error_cleanup,
    'last_cleanup_read_notifications', last_notification_cleanup
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ops_health(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health(integer) TO authenticated, service_role;
