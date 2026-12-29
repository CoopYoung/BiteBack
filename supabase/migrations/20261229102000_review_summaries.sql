/*
  Server-side restaurant review summaries.

  restaurant_reviews already stores restaurant_key. This adds city_key
  from the review city with the same trim, lowercase, collapsed-space
  rule as the other crowd tables. One review per diner per restaurant
  key is unchanged.

  get_restaurant_review_summary returns the review count, average
  rating, and 1–5 distribution for one restaurant key. A blank city
  aggregates every city. A city argument keeps that city_key only.
  The function is SECURITY INVOKER so the existing public SELECT
  policy still decides who can read the rows.
*/

ALTER TABLE public.restaurant_reviews
  ADD COLUMN IF NOT EXISTS city_key text
    GENERATED ALWAYS AS (public.city_key(city)) STORED;

CREATE OR REPLACE FUNCTION public.get_restaurant_review_summary(
  p_restaurant text,
  p_city text DEFAULT ''
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  review_count integer,
  average_rating numeric,
  rating_1 integer,
  rating_2 integer,
  rating_3 integer,
  rating_4 integer,
  rating_5 integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.restaurant_key(p_restaurant) AS restaurant_key,
    CASE
      WHEN public.city_key(p_city) = '' THEN ''
      ELSE public.city_key(p_city)
    END AS city_key,
    COUNT(*)::integer AS review_count,
    CASE
      WHEN COUNT(*) = 0 THEN NULL
      ELSE ROUND(AVG(r.rating)::numeric, 1)
    END AS average_rating,
    COUNT(*) FILTER (WHERE r.rating = 1)::integer AS rating_1,
    COUNT(*) FILTER (WHERE r.rating = 2)::integer AS rating_2,
    COUNT(*) FILTER (WHERE r.rating = 3)::integer AS rating_3,
    COUNT(*) FILTER (WHERE r.rating = 4)::integer AS rating_4,
    COUNT(*) FILTER (WHERE r.rating = 5)::integer AS rating_5
  FROM public.restaurant_reviews r
  WHERE r.restaurant_key = public.restaurant_key(p_restaurant)
    AND (
      public.city_key(p_city) = ''
      OR r.city_key = public.city_key(p_city)
    );
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_review_summary(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_restaurant_review_summary(text, text) TO anon, authenticated, service_role;
