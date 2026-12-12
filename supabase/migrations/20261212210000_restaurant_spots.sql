/*
  Public restaurant spots for the nearby map.

  receipts.location_lat and receipts.location_lng already exist and stay
  nullable. This does not add a geocoding API or an API key. Spots without
  coordinates are still listed; they simply have no pin.

  The function is security definer so signed-in users can see aggregate
  restaurant value without reading another person's receipt, photo, or OCR
  text. Realtime still publishes only receipt ids.
*/

CREATE OR REPLACE FUNCTION public.list_restaurant_spots()
RETURNS TABLE (
  restaurant_name text,
  location_city text,
  location_lat numeric,
  location_lng numeric,
  best_score numeric,
  scan_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    restaurant_name,
    COALESCE(location_city, '') AS location_city,
    location_lat,
    location_lng,
    MAX(calories_per_dollar) AS best_score,
    COUNT(*)::bigint AS scan_count
  FROM public.receipts
  WHERE total > 0
  GROUP BY restaurant_name, COALESCE(location_city, ''), location_lat, location_lng;
$$;

REVOKE ALL ON FUNCTION public.list_restaurant_spots() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_restaurant_spots() TO anon, authenticated;
