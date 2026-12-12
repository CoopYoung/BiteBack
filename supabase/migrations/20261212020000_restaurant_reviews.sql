/*
  Crowdsourced restaurant reviews.

  One review per user per restaurant. The restaurant key is the trimmed,
  lowercased name with internal whitespace collapsed, so "Taco  Bell" and
  "taco bell" share a page. City is stored for display and is not part of
  the unique key, because users.city is free text.

  Apply this migration before reviews can be saved.
*/

CREATE TABLE IF NOT EXISTS restaurant_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_name TEXT NOT NULL,
  restaurant_key TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL DEFAULT '',
  receipt_id UUID REFERENCES receipts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT restaurant_reviews_body_len CHECK (char_length(body) <= 500),
  UNIQUE (user_id, restaurant_key)
);

ALTER TABLE restaurant_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read restaurant reviews"
  ON restaurant_reviews FOR SELECT
  USING (true);

CREATE POLICY "Users can insert own restaurant reviews"
  ON restaurant_reviews FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      receipt_id IS NULL
      OR EXISTS (
        SELECT 1 FROM receipts
        WHERE receipts.id = receipt_id
          AND receipts.user_id = auth.uid()
      )
    )
  );

CREATE POLICY "Users can update own restaurant reviews"
  ON restaurant_reviews FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND (
      receipt_id IS NULL
      OR EXISTS (
        SELECT 1 FROM receipts
        WHERE receipts.id = receipt_id
          AND receipts.user_id = auth.uid()
      )
    )
  );

CREATE POLICY "Users can delete own restaurant reviews"
  ON restaurant_reviews FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_restaurant_reviews_key
  ON restaurant_reviews (restaurant_key, created_at DESC);

CREATE OR REPLACE FUNCTION normalize_restaurant_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  author_name TEXT;
BEGIN
  NEW.restaurant_name := TRIM(NEW.restaurant_name);
  NEW.restaurant_key := LOWER(REGEXP_REPLACE(NEW.restaurant_name, '\s+', ' ', 'g'));
  NEW.city := COALESCE(TRIM(NEW.city), '');
  NEW.body := TRIM(COALESCE(NEW.body, ''));

  -- Ignore the client-supplied name. Profiles are readable, so this
  -- copies the author's current display name.
  SELECT COALESCE(TRIM(display_name), '')
  INTO author_name
  FROM users
  WHERE id = NEW.user_id;
  NEW.display_name := COALESCE(author_name, '');

  IF NEW.restaurant_key = '' THEN
    RAISE EXCEPTION 'Restaurant name is required';
  END IF;
  IF char_length(NEW.body) > 500 THEN
    RAISE EXCEPTION 'Review is too long';
  END IF;
  IF NEW.receipt_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM receipts
    WHERE id = NEW.receipt_id
      AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Receipt does not belong to you';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_restaurant_review_before_write ON restaurant_reviews;

CREATE TRIGGER normalize_restaurant_review_before_write
  BEFORE INSERT OR UPDATE ON restaurant_reviews
  FOR EACH ROW EXECUTE FUNCTION normalize_restaurant_review();

DROP TRIGGER IF EXISTS set_restaurant_reviews_updated_at ON restaurant_reviews;

CREATE TRIGGER set_restaurant_reviews_updated_at
  BEFORE UPDATE ON restaurant_reviews
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
