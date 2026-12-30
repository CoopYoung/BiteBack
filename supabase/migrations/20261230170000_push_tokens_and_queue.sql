/*
  Push tokens and a durable queue for remote notifications.

  Each signed-in device registers one Expo push token. The owner can
  read their own rows. Writes go through register_push_token and
  unregister_push_token. A notification insert enqueues at most one
  push job. Clients cannot read or write the queue.

  refresh_bitter_scores() is unchanged. Saved-item alerts still insert
  into notifications; this trigger hooks that insert.
*/

CREATE TABLE IF NOT EXISTS public.push_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  platform TEXT NOT NULL,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT push_tokens_token_key UNIQUE (token),
  CONSTRAINT push_tokens_platform_check CHECK (platform IN ('ios', 'android')),
  CONSTRAINT push_tokens_token_len CHECK (char_length(token) BETWEEN 16 AND 200)
);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own push tokens"
  ON public.push_tokens FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.push_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.push_tokens TO authenticated;
GRANT ALL ON TABLE public.push_tokens TO service_role;

CREATE INDEX IF NOT EXISTS push_tokens_user_enabled_idx
  ON public.push_tokens (user_id)
  WHERE enabled;

CREATE TABLE IF NOT EXISTS public.notification_push_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  ticket_ids TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  CONSTRAINT notification_push_queue_notification_key UNIQUE (notification_id),
  CONSTRAINT notification_push_queue_status_check CHECK (
    status IN ('pending', 'sending', 'sent', 'failed', 'skipped')
  ),
  CONSTRAINT notification_push_queue_attempts_check CHECK (attempts >= 0 AND attempts <= 8)
);

ALTER TABLE public.notification_push_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notification_push_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.notification_push_queue TO service_role;

CREATE INDEX IF NOT EXISTS notification_push_queue_drain_idx
  ON public.notification_push_queue (status, next_attempt_at, created_at);

CREATE OR REPLACE FUNCTION public.register_push_token(p_token text, p_platform text)
RETURNS public.push_tokens
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  cleaned text;
  row public.push_tokens;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  cleaned := btrim(COALESCE(p_token, ''));
  IF char_length(cleaned) < 16 OR char_length(cleaned) > 200 THEN
    RAISE EXCEPTION 'push token required';
  END IF;
  IF p_platform IS NULL OR p_platform NOT IN ('ios', 'android') THEN
    RAISE EXCEPTION 'push platform required';
  END IF;

  INSERT INTO public.push_tokens (user_id, token, platform, last_seen, enabled)
  VALUES (diner, cleaned, p_platform, now(), true)
  ON CONFLICT (token) DO UPDATE SET
    user_id = diner,
    platform = EXCLUDED.platform,
    last_seen = now(),
    enabled = true;

  SELECT * INTO row
  FROM public.push_tokens
  WHERE token = cleaned;
  RETURN row;
END;
$$;

CREATE OR REPLACE FUNCTION public.unregister_push_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  cleaned text;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  cleaned := btrim(COALESCE(p_token, ''));
  IF cleaned = '' THEN
    RETURN;
  END IF;
  DELETE FROM public.push_tokens
  WHERE user_id = diner
    AND token = cleaned;
END;
$$;

CREATE OR REPLACE FUNCTION public.unregister_my_push_tokens()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  DELETE FROM public.push_tokens
  WHERE user_id = diner;
END;
$$;

REVOKE ALL ON FUNCTION public.register_push_token(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unregister_push_token(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.unregister_my_push_tokens() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_push_token(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unregister_push_token(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.unregister_my_push_tokens() TO authenticated, service_role;
