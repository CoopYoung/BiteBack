/*
  Keep is_premium locked for every caller except the service role.

  The previous check only ran when auth.role() = 'authenticated', so a
  missing or unexpected role could change the flag. Any role other than
  service_role now leaves is_premium unchanged on update and false on
  insert. A profile name update still saves.
*/

CREATE OR REPLACE FUNCTION public.lock_premium_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.is_premium := false;
    ELSE
      NEW.is_premium := OLD.is_premium;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_premium_flag() FROM PUBLIC;
