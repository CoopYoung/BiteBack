/*
  Make the write-rate check safe under concurrency and keep write_events
  bounded.

  The previous trigger counted recent rows and then inserted, with no lock.
  Concurrent writes from one diner could all pass the count and exceed the
  cap. This version takes a transaction-scoped advisory lock per user and
  kind before counting, so those writes serialize.

  After the lock, rows older than the one-hour window are deleted for that
  user and kind. The count only looks at the last hour, so pruning does not
  change the rate-limit result. Rows for diners who stop writing remain
  until that account is deleted (ON DELETE CASCADE) or they write again.
*/

CREATE INDEX IF NOT EXISTS write_events_created_at_idx
  ON public.write_events (created_at);

CREATE OR REPLACE FUNCTION public.enforce_write_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  recent INT;
  cap INT;
  actor UUID;
  write_kind TEXT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'posts' THEN
    actor := NEW.user_id;
    write_kind := 'post';
    cap := 10;
  ELSIF TG_TABLE_NAME = 'post_comments' THEN
    actor := NEW.user_id;
    write_kind := 'comment';
    cap := 30;
  ELSIF TG_TABLE_NAME = 'post_likes' THEN
    actor := NEW.user_id;
    write_kind := 'like';
    cap := 60;
  ELSIF TG_TABLE_NAME = 'user_follows' THEN
    actor := NEW.follower_id;
    write_kind := 'follow';
    cap := 30;
  ELSE
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(actor::text),
    pg_catalog.hashtext(write_kind)
  );

  DELETE FROM public.write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at <= now() - interval '1 hour';

  SELECT count(*) INTO recent
  FROM public.write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at > now() - interval '1 hour';

  IF recent >= cap THEN
    RAISE EXCEPTION 'Too many writes. Try again later.';
  END IF;

  INSERT INTO public.write_events (user_id, kind) VALUES (actor, write_kind);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_write_rate_limit() FROM PUBLIC;
