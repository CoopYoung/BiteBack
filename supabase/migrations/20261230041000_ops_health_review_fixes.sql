/*
  Review fixes for the operations health dashboard.

  ops_metric_events stores anonymous cache hits and export requests.
  data_export_events remains a short-lived rate-limit table and is deleted
  after two days by a diner's next export, so it cannot drive 7- or 30-day
  dashboard counts.
*/

CREATE TABLE IF NOT EXISTS public.ops_metric_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('cached_scan', 'export')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ops_metric_events_kind_created_idx
  ON public.ops_metric_events (kind, created_at DESC);

ALTER TABLE public.ops_metric_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ops_metric_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ops_metric_events TO service_role;

CREATE OR REPLACE FUNCTION public.record_ops_export_metric()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.ops_metric_events (kind, created_at)
  VALUES ('export', NEW.created_at);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ops_export_metric() FROM PUBLIC, anon, authenticated;

DO $migration$
BEGIN
  LOCK TABLE public.data_export_events IN SHARE ROW EXCLUSIVE MODE;

  CREATE TRIGGER record_ops_export_metric
    AFTER INSERT ON public.data_export_events
    FOR EACH ROW
    EXECUTE FUNCTION public.record_ops_export_metric();

  INSERT INTO public.ops_metric_events (kind, created_at)
  SELECT 'export', created_at
  FROM public.data_export_events
  WHERE created_at >= now() - interval '31 days';
END
$migration$;

CREATE OR REPLACE FUNCTION public.record_receipt_scan_cache_hit()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'record_receipt_scan_cache_hit is limited to service_role';
  END IF;

  INSERT INTO public.ops_metric_events (kind) VALUES ('cached_scan');
END;
$$;

REVOKE ALL ON FUNCTION public.record_receipt_scan_cache_hit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_receipt_scan_cache_hit() TO service_role;

CREATE OR REPLACE FUNCTION public.ops_health_redact(p_message text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
DECLARE
  msg text := COALESCE(p_message, '');
BEGIN
  -- Credentials embedded in URLs, and URL query strings or fragments.
  msg := regexp_replace(msg, '([a-z][a-z0-9+.-]*://)[^[:space:]/@]+@', '\1[redacted]@', 'gi');
  msg := regexp_replace(msg, '(https?://[^[:space:]?#]+)[?#][^[:space:]]*', '\1?[redacted]', 'gi');

  msg := regexp_replace(msg, 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)?', '[redacted]', 'gi');
  msg := regexp_replace(msg, '(Bearer|Basic)[[:space:]]+[A-Za-z0-9._~+/=-]+', '\1 [redacted]', 'gi');
  msg := regexp_replace(
    msg,
    '((access[_-]?token|refresh[_-]?token|id[_-]?token|token|api[_-]?key|secret|password|passwd|authorization|cookie|session[_-]?id|signature)["'']?[[:space:]]*[:=][[:space:]]*["'']?)[^[:space:]"'',;&}]+',
    '\1[redacted]',
    'gi'
  );
  msg := regexp_replace(
    msg,
    '(sb_secret_|sb_publishable_|sk_live_|sk_test_|sk-proj-|sk-ant-|sk-|ghp_|github_pat_)[A-Za-z0-9_-]{8,}',
    '[redacted]',
    'gi'
  );

  msg := regexp_replace(msg, '[^[:space:]@<>(),;:"''=]+(@|%40)[^[:space:]@<>(),;"'']+', '[redacted]', 'gi');
  msg := regexp_replace(msg, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', '[redacted]', 'gi');

  -- Long opaque tokens and hashes.
  msg := regexp_replace(msg, '[A-Za-z0-9_+/=-]{32,}', '[redacted]', 'g');

  msg := regexp_replace(msg, '[[:space:]]+', ' ', 'g');
  RETURN left(msg, 80);
END;
$$;

REVOKE ALL ON FUNCTION public.ops_health_redact(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ops_health_redact(text) TO service_role;

DROP INDEX IF EXISTS public.receipt_scan_cache_created_idx;
DROP INDEX IF EXISTS public.data_export_events_created_idx;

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

  DELETE FROM public.ops_metric_events
  WHERE created_at < now() - interval '31 days';

  PERFORM public.record_ops_job_run('cleanup_app_errors', removed);
  RETURN removed;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_app_errors() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_app_errors() TO service_role;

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
      to_char(series.day, 'YYYY-MM-DD') AS day,
      COALESCE(err.count, 0)::integer AS count
    FROM generate_series(
      (window_start AT TIME ZONE 'utc')::date,
      today,
      interval '1 day'
    ) AS series(day)
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'utc')::date AS day, COUNT(*) AS count
      FROM public.app_errors
      WHERE created_at >= window_start
      GROUP BY 1
    ) err ON err.day = series.day::date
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
      to_char(series.day, 'YYYY-MM-DD') AS day,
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
      FROM public.ops_metric_events
      WHERE kind = 'cached_scan'
        AND created_at >= window_start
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
      to_char(series.day, 'YYYY-MM-DD') AS day,
      COALESCE(evt.count, 0)::integer AS count
    FROM generate_series(
      (window_start AT TIME ZONE 'utc')::date,
      today,
      interval '1 day'
    ) AS series(day)
    LEFT JOIN (
      SELECT (created_at AT TIME ZONE 'utc')::date AS day, COUNT(*) AS count
      FROM public.ops_metric_events
      WHERE kind = 'export'
        AND created_at >= window_start
      GROUP BY 1
    ) evt ON evt.day = series.day::date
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
