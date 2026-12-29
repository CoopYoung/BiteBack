/*
  First-run onboarding completion.

  users.onboarded_at is private to the owner, the same way bio, dietary
  preferences, premium, and time_zone already are. It stays off the
  public SELECT grant. The owner loads it through get_own_profile().

  Existing rows are backfilled so current diners are not treated as new.
  New sign-ups keep a null onboarded_at until mark_onboarded() stamps
  now(). Clients cannot write the column directly.

  mark_onboarded() is SECURITY DEFINER, pins search_path, checks
  auth.uid(), and is executable by authenticated only.
*/

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS onboarded_at TIMESTAMPTZ;

UPDATE public.users
SET onboarded_at = COALESCE(created_at, now())
WHERE onboarded_at IS NULL;

CREATE OR REPLACE FUNCTION public.lock_onboarded_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- PostgREST runs as anon/authenticated. SECURITY DEFINER RPCs and the
  -- service role run as the table owner, so mark_onboarded() can stamp.
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.onboarded_at := NULL;
    ELSE
      NEW.onboarded_at := OLD.onboarded_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_lock_onboarded_at ON public.users;
CREATE TRIGGER users_lock_onboarded_at
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_onboarded_at();

CREATE OR REPLACE FUNCTION public.mark_onboarded()
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  stamped TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  UPDATE public.users
  SET onboarded_at = COALESCE(onboarded_at, now())
  WHERE id = auth.uid()
  RETURNING onboarded_at INTO stamped;

  IF stamped IS NULL THEN
    RAISE EXCEPTION 'profile not found';
  END IF;

  RETURN stamped;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_onboarded_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_onboarded() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_onboarded() TO authenticated;
