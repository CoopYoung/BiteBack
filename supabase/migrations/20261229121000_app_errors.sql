/*
  Store client crash and rejection reports.

  Anyone, signed in or not, may insert a row. The trigger forces user_id
  to auth.uid() (null for anon), truncates message and stack, and rate
  limits the write. Signed-in diners are capped per user. Anonymous
  inserts share one cheap global cap. Clients cannot read the table.
  cleanup_app_errors() deletes rows older than 30 days and is granted
  only to service_role.
*/

CREATE TABLE IF NOT EXISTS public.app_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  message TEXT NOT NULL,
  stack TEXT,
  screen TEXT,
  app_version TEXT,
  platform TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_errors_created_at_idx
  ON public.app_errors (created_at);

CREATE INDEX IF NOT EXISTS app_errors_user_created_idx
  ON public.app_errors (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.app_error_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS app_error_events_user_created_idx
  ON public.app_error_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS app_error_events_created_at_idx
  ON public.app_error_events (created_at);

ALTER TABLE public.app_errors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_error_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.enforce_app_error_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  recent INT;
  cap INT;
  actor UUID;
BEGIN
  NEW.user_id := auth.uid();
  NEW.message := left(coalesce(NEW.message, ''), 500);
  IF NEW.message = '' THEN
    NEW.message := 'Unknown error';
  END IF;
  IF NEW.stack IS NOT NULL THEN
    NEW.stack := left(NEW.stack, 4000);
  END IF;
  IF NEW.screen IS NOT NULL THEN
    NEW.screen := left(NEW.screen, 120);
  END IF;
  IF NEW.app_version IS NOT NULL THEN
    NEW.app_version := left(NEW.app_version, 40);
  END IF;
  IF NEW.platform IS NOT NULL THEN
    NEW.platform := left(NEW.platform, 40);
  END IF;

  IF auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  actor := NEW.user_id;
  cap := CASE WHEN actor IS NULL THEN 100 ELSE 20 END;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(coalesce(actor::text, 'anon')),
    pg_catalog.hashtext('app_error')
  );

  DELETE FROM public.app_error_events
  WHERE created_at <= now() - interval '1 hour'
    AND (
      (actor IS NULL AND user_id IS NULL)
      OR (actor IS NOT NULL AND user_id = actor)
    );

  SELECT count(*) INTO recent
  FROM public.app_error_events
  WHERE created_at > now() - interval '1 hour'
    AND (
      (actor IS NULL AND user_id IS NULL)
      OR (actor IS NOT NULL AND user_id = actor)
    );

  IF recent >= cap THEN
    RAISE EXCEPTION 'Too many error reports. Try again later.';
  END IF;

  INSERT INTO public.app_error_events (user_id) VALUES (actor);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_app_error_insert ON public.app_errors;
CREATE TRIGGER enforce_app_error_insert
  BEFORE INSERT ON public.app_errors
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_app_error_insert();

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

  RETURN removed;
END;
$$;

DROP POLICY IF EXISTS app_errors_insert_anon ON public.app_errors;
CREATE POLICY app_errors_insert_anon
  ON public.app_errors
  FOR INSERT
  TO anon
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

DROP POLICY IF EXISTS app_errors_insert_authenticated ON public.app_errors;
CREATE POLICY app_errors_insert_authenticated
  ON public.app_errors
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

REVOKE ALL ON TABLE public.app_errors FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.app_errors TO anon, authenticated;

REVOKE ALL ON TABLE public.app_error_events FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.enforce_app_error_insert() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cleanup_app_errors() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_app_errors() TO service_role;
