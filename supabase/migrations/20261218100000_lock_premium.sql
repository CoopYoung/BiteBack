/*
  A signed-in diner cannot grant themselves premium.

  is_premium stays false on insert and cannot change on update when the
  caller is the authenticated app user. The service role can set the
  flag. There is no checkout in the app.
*/

CREATE OR REPLACE FUNCTION public.lock_premium_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_premium := false;
    ELSE
      NEW.is_premium := OLD.is_premium;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lock_premium_flag ON public.users;
CREATE TRIGGER lock_premium_flag
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_premium_flag();

REVOKE ALL ON FUNCTION public.lock_premium_flag() FROM PUBLIC;
