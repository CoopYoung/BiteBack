/*
  Distinct restaurant names from the caller's scored receipts.

  Crowd picks used to download every receipt, drafts included, and could
  hit the API row cap. This returns one trimmed name per restaurant where
  total > 0.
*/

CREATE OR REPLACE FUNCTION public.list_scanned_restaurant_names()
RETURNS TABLE (restaurant_name TEXT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT btrim(r.restaurant_name) AS restaurant_name
  FROM public.receipts r
  WHERE r.user_id = auth.uid()
    AND r.total > 0
    AND btrim(COALESCE(r.restaurant_name, '')) <> '';
$$;

REVOKE ALL ON FUNCTION public.list_scanned_restaurant_names() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_scanned_restaurant_names() TO authenticated;
