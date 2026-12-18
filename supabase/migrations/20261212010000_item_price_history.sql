/*
  Weekly price history per restaurant item.

  line_items are private to the receipt owner, and item_medians only keeps
  the running average. This table stores a public weekly average so the app
  can show whether a price is rising, falling, or holding steady.

  Rows are written by a security-definer trigger. Clients can read them and
  cannot insert or update them directly.

  Apply this migration on the Supabase project before price trends will load.
*/

CREATE TABLE IF NOT EXISTS item_price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT NOT NULL,
  restaurant_name TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  week_start DATE NOT NULL,
  average_price DECIMAL(10, 2) NOT NULL,
  sample_count INT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (item_name, restaurant_name, city, week_start)
);

ALTER TABLE item_price_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read item price history"
  ON item_price_history FOR SELECT
  USING (true);

CREATE INDEX IF NOT EXISTS idx_item_price_history_lookup
  ON item_price_history (restaurant_name, week_start);

CREATE OR REPLACE FUNCTION record_item_price_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  receipt_restaurant TEXT;
  receipt_city TEXT;
  bucket DATE;
  item_key TEXT;
BEGIN
  SELECT
    COALESCE(NULLIF(TRIM(restaurant_name), ''), ''),
    COALESCE(NULLIF(TRIM(location_city), ''), ''),
    date_trunc('week', COALESCE(created_at, now()))::date
  INTO receipt_restaurant, receipt_city, bucket
  FROM receipts
  WHERE id = NEW.receipt_id;

  IF receipt_restaurant IS NULL THEN
    RETURN NEW;
  END IF;

  item_key := LOWER(TRIM(NEW.item_name));
  IF item_key = '' OR NEW.price IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO item_price_history (
    item_name,
    restaurant_name,
    city,
    week_start,
    average_price,
    sample_count
  )
  VALUES (
    item_key,
    receipt_restaurant,
    receipt_city,
    bucket,
    NEW.price,
    1
  )
  ON CONFLICT (item_name, restaurant_name, city, week_start)
  DO UPDATE SET
    average_price = ROUND(
      (
        item_price_history.average_price * item_price_history.sample_count
        + EXCLUDED.average_price
      ) / (item_price_history.sample_count + 1),
      2
    ),
    sample_count = item_price_history.sample_count + 1,
    updated_at = now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS record_price_history_on_line_item ON line_items;

CREATE TRIGGER record_price_history_on_line_item
  AFTER INSERT ON line_items
  FOR EACH ROW EXECUTE FUNCTION record_item_price_history();

-- Seed history from receipts already in the database. Weeks use the receipt
-- date, matching the trigger. Re-running the migration does not double count.
INSERT INTO item_price_history (
  item_name,
  restaurant_name,
  city,
  week_start,
  average_price,
  sample_count
)
SELECT
  LOWER(TRIM(li.item_name)),
  COALESCE(NULLIF(TRIM(r.restaurant_name), ''), ''),
  COALESCE(NULLIF(TRIM(r.location_city), ''), ''),
  date_trunc('week', COALESCE(r.created_at, now()))::date,
  ROUND(AVG(li.price), 2),
  COUNT(*)::int
FROM line_items li
JOIN receipts r ON r.id = li.receipt_id
WHERE TRIM(li.item_name) <> ''
  AND li.price IS NOT NULL
GROUP BY 1, 2, 3, 4
ON CONFLICT (item_name, restaurant_name, city, week_start) DO NOTHING;
