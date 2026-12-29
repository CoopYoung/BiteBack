/*
  Warn a diner before saving a receipt that looks like one they already saved.

  receipts.image_hash stores a content hash of the photo. Native Expo Go
  writes the MD5 from expo-file-system. Web writes a SHA-256 hex digest
  from crypto.subtle. The two algorithms produce different lengths, so a
  hash only matches another hash from the same platform. Old receipts
  stay null: hashing stored photos is not possible from SQL, so those
  rows match only on restaurant, city, total, and calendar day.

  Calendar day is UTC. Receipts have no separate printed-date column, so
  the day is (created_at AT TIME ZONE 'UTC')::date. That is the same UTC
  day the scan streak already uses.

  find_possible_duplicate_receipts is SECURITY INVOKER. Row Level Security
  still limits the read to the caller's receipts. The function also
  filters user_id = auth.uid() and skips drafts (total not greater than 0).
  p_exclude_id keeps the receipt being saved from matching itself.
*/

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS image_hash text;

CREATE INDEX IF NOT EXISTS idx_receipts_user_image_hash
  ON public.receipts (user_id, image_hash)
  WHERE image_hash IS NOT NULL;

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
        AND (r.created_at AT TIME ZONE 'UTC')::date = p_day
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
