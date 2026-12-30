/*
  Enqueue a push when a notification is stored, then let send-push
  claim, complete, retry, or skip the job.

  A notification is pushed at most once. Quiet hours delay the job
  until the diner's local quiet window ends. Hosted drain: see
  RELEASING.md.
*/

CREATE OR REPLACE FUNCTION public.push_actor_name(p_actor uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_actor IS NULL THEN 'BiteBack'
    WHEN public.is_user_hidden(p_actor) THEN 'A diner'
    ELSE COALESCE(
      (
        SELECT NULLIF(btrim(u.display_name), '')
        FROM public.users u
        WHERE u.id = p_actor
      ),
      'A diner'
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.push_notification_body(p_note public.notifications)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor text;
  place text;
  stored text;
BEGIN
  actor := public.push_actor_name(p_note.actor_id);
  place := NULLIF(btrim(COALESCE(p_note.restaurant_name, '')), '');
  stored := NULLIF(btrim(COALESCE(p_note.body, '')), '');

  IF p_note.kind IN (
    'content_hidden', 'content_unhidden', 'appeal_upheld', 'appeal_restored', 'moderation'
  ) THEN
    RETURN COALESCE(stored, 'A moderation update is ready');
  END IF;
  IF p_note.kind = 'account_security' THEN
    RETURN 'Account security notice';
  END IF;
  IF p_note.kind = 'like' THEN
    RETURN actor || ' liked your score';
  END IF;
  IF p_note.kind = 'comment' THEN
    RETURN actor || ' commented on your score';
  END IF;
  IF p_note.kind = 'follow' THEN
    RETURN actor || ' followed you';
  END IF;
  IF p_note.kind = 'go_verdict' THEN
    RETURN CASE WHEN place IS NULL THEN actor || ' said Go' ELSE actor || ' said Go at ' || place END;
  END IF;
  IF p_note.kind IN ('bitter_trend', 'dish_trend', 'saved_price_change') THEN
    IF stored IS NOT NULL THEN
      RETURN stored;
    END IF;
    IF p_note.kind = 'dish_trend' THEN
      RETURN CASE WHEN place IS NULL THEN 'Score changed for a saved dish' ELSE 'Score changed for a saved dish at ' || place END;
    END IF;
    IF p_note.kind = 'saved_price_change' THEN
      RETURN CASE WHEN place IS NULL THEN 'Typical price changed for a saved item' ELSE 'Typical price changed at ' || place END;
    END IF;
    RETURN CASE WHEN place IS NULL THEN 'Score changed at a saved restaurant' ELSE 'Score changed at ' || place END;
  END IF;
  IF p_note.kind = 'budget_reminder' THEN
    RETURN 'You may go over your monthly budget';
  END IF;
  RETURN 'You have a new notification';
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_notification_push()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  next_at timestamptz;
BEGIN
  IF NOT public.push_kind_enabled(NEW.user_id, NEW.kind) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.push_tokens t
    WHERE t.user_id = NEW.user_id AND t.enabled
  ) THEN
    RETURN NEW;
  END IF;

  next_at := now();
  IF public.diner_in_quiet_hours(NEW.user_id, now()) THEN
    next_at := public.quiet_hours_end_at(NEW.user_id, now());
  END IF;

  INSERT INTO public.notification_push_queue (
    notification_id, user_id, status, next_attempt_at
  ) VALUES (
    NEW.id, NEW.user_id, 'pending', next_at
  )
  ON CONFLICT (notification_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notifications_enqueue_push ON public.notifications;
CREATE TRIGGER notifications_enqueue_push
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_notification_push();

CREATE OR REPLACE FUNCTION public.claim_push_jobs(p_limit integer DEFAULT 50)
RETURNS TABLE (
  job_id uuid,
  notification_id uuid,
  user_id uuid,
  kind text,
  body text,
  restaurant_name text,
  city text,
  item_name text,
  post_id uuid,
  actor_id uuid,
  target_type text,
  target_id uuid,
  badge integer,
  tokens text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  batch integer;
BEGIN
  batch := GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));

  RETURN QUERY
  WITH due AS (
    SELECT q.id
    FROM public.notification_push_queue q
    WHERE q.status IN ('pending', 'sending')
      AND q.next_attempt_at <= now()
      AND q.attempts < 8
    ORDER BY q.next_attempt_at, q.created_at
    LIMIT batch
    FOR UPDATE SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notification_push_queue q
    SET status = 'sending',
        attempts = q.attempts + 1,
        next_attempt_at = now() + interval '2 minutes',
        updated_at = now()
    FROM due
    WHERE q.id = due.id
    RETURNING q.*
  )
  SELECT
    c.id,
    n.id,
    n.user_id,
    n.kind,
    public.push_notification_body(n),
    n.restaurant_name,
    n.city,
    n.item_name,
    n.post_id,
    n.actor_id,
    n.target_type,
    n.target_id,
    (
      SELECT count(*)::integer
      FROM public.notifications unread
      WHERE unread.user_id = n.user_id
        AND unread.read_at IS NULL
    ),
    COALESCE((
      SELECT array_agg(t.token ORDER BY t.last_seen DESC)
      FROM public.push_tokens t
      WHERE t.user_id = n.user_id
        AND t.enabled
    ), '{}')
  FROM claimed c
  JOIN public.notifications n ON n.id = c.notification_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_push_job(
  p_job_id uuid,
  p_status text,
  p_ticket_ids text[] DEFAULT '{}',
  p_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  job public.notification_push_queue;
  backoff interval;
BEGIN
  SELECT * INTO job
  FROM public.notification_push_queue
  WHERE id = p_job_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF job.status = 'sent' THEN
    RETURN;
  END IF;

  IF p_status = 'sent' THEN
    UPDATE public.notification_push_queue
    SET status = 'sent',
        ticket_ids = COALESCE(p_ticket_ids, '{}'),
        last_error = NULL,
        sent_at = now(),
        updated_at = now()
    WHERE id = p_job_id;
    RETURN;
  END IF;

  IF p_status = 'skipped' THEN
    UPDATE public.notification_push_queue
    SET status = 'skipped',
        last_error = left(COALESCE(p_error, 'skipped'), 280),
        updated_at = now()
    WHERE id = p_job_id;
    RETURN;
  END IF;

  IF job.attempts >= 5 THEN
    UPDATE public.notification_push_queue
    SET status = 'failed',
        last_error = left(COALESCE(p_error, 'failed'), 280),
        updated_at = now()
    WHERE id = p_job_id;
    RETURN;
  END IF;

  backoff := make_interval(mins => (2 ^ GREATEST(job.attempts - 1, 0))::integer);
  UPDATE public.notification_push_queue
  SET status = 'pending',
      next_attempt_at = now() + backoff,
      last_error = left(COALESCE(p_error, 'retry'), 280),
      ticket_ids = COALESCE(p_ticket_ids, ticket_ids),
      updated_at = now()
  WHERE id = p_job_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.defer_push_job_for_quiet_hours(p_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  job public.notification_push_queue;
BEGIN
  SELECT * INTO job FROM public.notification_push_queue WHERE id = p_job_id;
  IF NOT FOUND OR job.status = 'sent' THEN
    RETURN;
  END IF;
  UPDATE public.notification_push_queue
  SET status = 'pending',
      attempts = GREATEST(attempts - 1, 0),
      next_attempt_at = public.quiet_hours_end_at(job.user_id, now()),
      updated_at = now()
  WHERE id = p_job_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.disable_push_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.push_tokens
  SET enabled = false,
      last_seen = now()
  WHERE token = btrim(COALESCE(p_token, ''));
END;
$$;

CREATE OR REPLACE FUNCTION public.push_job_should_send(p_job_id uuid)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  job public.notification_push_queue;
  note public.notifications;
BEGIN
  SELECT * INTO job FROM public.notification_push_queue WHERE id = p_job_id;
  IF NOT FOUND THEN
    RETURN 'missing';
  END IF;
  IF job.status = 'sent' THEN
    RETURN 'already_sent';
  END IF;
  SELECT * INTO note FROM public.notifications WHERE id = job.notification_id;
  IF NOT FOUND THEN
    RETURN 'missing';
  END IF;
  IF NOT public.push_kind_enabled(note.user_id, note.kind) THEN
    RETURN 'opted_out';
  END IF;
  IF public.diner_in_quiet_hours(note.user_id, now()) THEN
    RETURN 'quiet_hours';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.push_tokens t
    WHERE t.user_id = note.user_id AND t.enabled
  ) THEN
    RETURN 'no_token';
  END IF;
  RETURN 'send';
END;
$$;

REVOKE ALL ON FUNCTION public.push_actor_name(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.push_notification_body(public.notifications) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enqueue_notification_push() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_push_jobs(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_push_job(uuid, text, text[], text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.defer_push_job_for_quiet_hours(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.disable_push_token(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.push_job_should_send(uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.push_actor_name(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_notification_body(public.notifications) TO service_role;
GRANT EXECUTE ON FUNCTION public.enqueue_notification_push() TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_push_jobs(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_push_job(uuid, text, text[], text) TO service_role;
GRANT EXECUTE ON FUNCTION public.defer_push_job_for_quiet_hours(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.disable_push_token(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.push_job_should_send(uuid) TO service_role;
