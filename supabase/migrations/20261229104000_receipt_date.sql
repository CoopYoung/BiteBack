/*
  Store the diner-reviewed receipt date separately from scan time.

  created_at stays the server/scan timestamp. History order, keyset paging,
  streaks, week in review, and leaderboards keep using created_at.
  receipt_date is the calendar day the diner confirmed, or null when they
  left the field blank.

  The duplicate same-day rule uses COALESCE(receipt_date, UTC created_at
  date) so a reviewed day can match even when the scan landed on another
  UTC day. The function signature is unchanged.
*/

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS receipt_date date;

CREATE OR REPLACE FUNCTION public.find_possible_duplicate_receipts(
  p_restaurant text,
  p_city text,
  p_total numeric,
  p_day date,
  p_image_hash text,
  p_exclude_id uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  created_at timestamptz,
  total numeric,
  restaurant_name text,
  matched_rule text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  WITH candidates AS (
    SELECT
      r.id,
      r.created_at,
      r.total,
      r.restaurant_name,
      (
        p_day IS NOT NULL
        AND p_total IS NOT NULL
        AND p_total > 0
        AND public.restaurant_key(p_restaurant) <> ''
        AND r.restaurant_key = public.restaurant_key(p_restaurant)
        AND r.city_key = public.city_key(p_city)
        AND r.total = p_total
        AND COALESCE(r.receipt_date, (r.created_at AT TIME ZONE 'UTC')::date) = p_day
      ) AS matched_details,
      (
        NULLIF(BTRIM(COALESCE(p_image_hash, '')), '') IS NOT NULL
        AND r.image_hash IS NOT NULL
        AND r.image_hash = LOWER(BTRIM(p_image_hash))
      ) AS matched_photo
    FROM public.receipts r
    WHERE r.user_id = auth.uid()
      AND r.total > 0
      AND (p_exclude_id IS NULL OR r.id <> p_exclude_id)
  )
  SELECT
    c.id,
    c.created_at,
    c.total,
    c.restaurant_name,
    CASE
      WHEN c.matched_details AND c.matched_photo THEN 'both'
      WHEN c.matched_photo THEN 'photo'
      ELSE 'details'
    END AS matched_rule
  FROM candidates c
  WHERE c.matched_details OR c.matched_photo
  ORDER BY c.created_at DESC, c.id DESC
  LIMIT 5;
$$;

REVOKE ALL ON FUNCTION public.find_possible_duplicate_receipts(text, text, numeric, date, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_possible_duplicate_receipts(text, text, numeric, date, text, uuid) TO authenticated;
