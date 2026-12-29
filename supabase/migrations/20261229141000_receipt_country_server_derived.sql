/*
  receipts.country is derived server-side from the receipt owner's profile
  country. A client-supplied receipts.country is ignored, so a diner cannot
  place a restaurant on another country's restaurant board by writing the
  column directly (authenticated has table-level INSERT/UPDATE on receipts).

  On update, a receipt keeps the country it was saved with. A receipt saved
  before its owner had a country picks up the owner's country on its next
  update.
*/

CREATE OR REPLACE FUNCTION public.set_receipt_country()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  owner_country TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.country IS NOT NULL THEN
    NEW.country := OLD.country;
    RETURN NEW;
  END IF;

  SELECT public.normalize_country_code(u.country)
  INTO owner_country
  FROM public.users u
  WHERE u.id = NEW.user_id;

  NEW.country := owner_country;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_receipt_country() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_receipt_country() TO service_role;
