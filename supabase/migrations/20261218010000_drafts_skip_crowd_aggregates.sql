/*
  Unfinished drafts have total <= 0. Stats, badges, the leaderboard, and
  restaurant spots already ignore them. Line items are normally inserted
  only after save, but a line item on a draft must not move public price
  medians or weekly price history.

  Bodies match the previous definitions, plus the total check. search_path
  keeps pg_temp last, matching 20261212193000_pin_function_search_path.sql.
*/

CREATE OR REPLACE FUNCTION update_item_medians()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_restaurant TEXT;
  receipt_city TEXT;
  receipt_total NUMERIC;
  item_key TEXT;
BEGIN
  SELECT restaurant_name, location_city, total
  INTO receipt_restaurant, receipt_city, receipt_total
  FROM receipts
  WHERE id = NEW.receipt_id;

  IF receipt_total IS NULL OR receipt_total <= 0 THEN
    RETURN NEW;
  END IF;

  item_key := LOWER(TRIM(NEW.item_name));
  receipt_restaurant := COALESCE(receipt_restaurant, '');
  receipt_city := COALESCE(receipt_city, '');

  INSERT INTO item_medians (
    item_name,
    restaurant_name,
    city,
    median_price,
    average_price,
    median_calories,
    sample_count
  )
  VALUES (
    item_key,
    receipt_restaurant,
    receipt_city,
    NEW.price,
    NEW.price,
    COALESCE(NEW.calories, 0),
    1
  )
  ON CONFLICT (item_name, restaurant_name, city)
  DO UPDATE SET
    average_price = (item_medians.average_price * item_medians.sample_count + NEW.price)
      / (item_medians.sample_count + 1),
    median_price = (item_medians.average_price * item_medians.sample_count + NEW.price)
      / (item_medians.sample_count + 1),
    median_calories = CASE
      WHEN NEW.calories IS NOT NULL
      THEN (
        (item_medians.median_calories * item_medians.sample_count + NEW.calories)
        / (item_medians.sample_count + 1)
      )::INT
      ELSE item_medians.median_calories
    END,
    sample_count = item_medians.sample_count + 1,
    last_updated = now();

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION record_item_price_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_restaurant TEXT;
  receipt_city TEXT;
  receipt_total NUMERIC;
  bucket DATE;
  item_key TEXT;
BEGIN
  SELECT
    COALESCE(NULLIF(TRIM(restaurant_name), ''), ''),
    COALESCE(NULLIF(TRIM(location_city), ''), ''),
    date_trunc('week', COALESCE(created_at, now()))::date,
    total
  INTO receipt_restaurant, receipt_city, bucket, receipt_total
  FROM receipts
  WHERE id = NEW.receipt_id;

  IF receipt_restaurant IS NULL OR receipt_total IS NULL OR receipt_total <= 0 THEN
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
