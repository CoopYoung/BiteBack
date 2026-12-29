/*
  Indexes chosen from EXPLAIN on the queries the app actually runs.

  receipts by user and newest first: home, history, and the share card
  walked idx_receipts_created_at and discarded other diners' rows.
  receipts by restaurant key and city: list_restaurant_spots and crowd
  price rebuilds seq-scanned receipts.
  item_price_history and item_medians lookups now filter on the keys.

  line_items by receipt_id, posts by created_at, reviews by restaurant
  key, follows, and likes already used an index on the real queries.
*/

CREATE INDEX IF NOT EXISTS idx_receipts_user_created
  ON public.receipts (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_receipts_restaurant_city_key
  ON public.receipts (restaurant_key, city_key)
  WHERE total > 0;

CREATE INDEX IF NOT EXISTS idx_item_price_history_keys
  ON public.item_price_history (restaurant_key, city_key, week_start DESC);

CREATE INDEX IF NOT EXISTS idx_item_medians_keys
  ON public.item_medians (restaurant_key, city_key);
