-- Keep App health reporting both photo pre-check counts and score refresh
-- status after 20261230120000 and 20261230130000 each replaced get_ops_health.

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
  last_score_refresh timestamptz;
  dirty_cities integer;
  scan_prompt_tokens bigint;
  scan_completion_tokens bigint;
  scan_total_tokens bigint;
  estimated_scan_cost_usd numeric;
  precheck_passed integer;
  precheck_warned integer;
  precheck_overridden integer;
  precheck_retaken integer;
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

  SELECT ran_at INTO last_score_refresh
  FROM public.ops_job_runs
  WHERE job_name = 'refresh_bitter_scores';

  SELECT COUNT(*)::integer INTO dirty_cities
  FROM public.bitter_score_dirty_cities;

  SELECT
    COALESCE(SUM(prompt_tokens), 0),
    COALESCE(SUM(completion_tokens), 0),
    COALESCE(SUM(total_tokens), 0),
    COALESCE(SUM(estimated_cost_usd), 0)
  INTO scan_prompt_tokens, scan_completion_tokens, scan_total_tokens, estimated_scan_cost_usd
  FROM public.receipt_scan_usage
  WHERE created_at >= window_start;

  SELECT
    COUNT(*) FILTER (WHERE kind = 'scan_precheck_pass'),
    COUNT(*) FILTER (WHERE kind = 'scan_precheck_warn'),
    COUNT(*) FILTER (WHERE kind = 'scan_precheck_override'),
    COUNT(*) FILTER (WHERE kind = 'scan_precheck_retake')
  INTO precheck_passed, precheck_warned, precheck_overridden, precheck_retaken
  FROM public.ops_metric_events
  WHERE created_at >= window_start
    AND kind IN (
      'scan_precheck_pass',
      'scan_precheck_warn',
      'scan_precheck_override',
      'scan_precheck_retake'
    );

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
    'last_cleanup_read_notifications', last_notification_cleanup,
    'last_refresh_bitter_scores', last_score_refresh,
    'score_refresh_dirty_cities', COALESCE(dirty_cities, 0),
    'score_refresh_stale', COALESCE(dirty_cities, 0) > 0 OR last_score_refresh IS NULL,
    'scan_prompt_tokens', scan_prompt_tokens,
    'scan_completion_tokens', scan_completion_tokens,
    'scan_total_tokens', scan_total_tokens,
    'estimated_scan_cost_usd', estimated_scan_cost_usd,
    'precheck_passed', COALESCE(precheck_passed, 0),
    'precheck_warned', COALESCE(precheck_warned, 0),
    'precheck_overridden', COALESCE(precheck_overridden, 0),
    'precheck_retaken', COALESCE(precheck_retaken, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_ops_health(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ops_health(integer) TO authenticated, service_role;
