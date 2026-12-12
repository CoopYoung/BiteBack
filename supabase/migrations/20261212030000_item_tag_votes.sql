/*
  Item tag voting.

  item_tags already stores a label on a line item with up_votes and
  down_votes counters, but nothing records who voted, and authenticated
  users cannot read other people's line items. This adds:

  - one vote per user per tag
  - a trigger that rewrites the counters from those votes
  - item_tag_tallies, a public sum by item, restaurant, and tag

  Apply this migration before tag voting will save.
*/

UPDATE item_tags
SET tag = LOWER(REGEXP_REPLACE(TRIM(tag), '\s+', ' ', 'g'))
WHERE tag IS NOT NULL;

DELETE FROM item_tags a
USING item_tags b
WHERE a.id > b.id
  AND a.line_item_id = b.line_item_id
  AND a.tag = b.tag;

CREATE UNIQUE INDEX IF NOT EXISTS idx_item_tags_line_item_tag
  ON item_tags (line_item_id, tag);

CREATE OR REPLACE FUNCTION normalize_item_tag()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.tag := LOWER(REGEXP_REPLACE(TRIM(NEW.tag), '\s+', ' ', 'g'));
  IF NEW.tag = '' OR char_length(NEW.tag) > 24 THEN
    RAISE EXCEPTION 'Tag must be 1-24 characters';
  END IF;
  NEW.up_votes := 0;
  NEW.down_votes := 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_item_tag_before_insert ON item_tags;

CREATE TRIGGER normalize_item_tag_before_insert
  BEFORE INSERT ON item_tags
  FOR EACH ROW EXECUTE FUNCTION normalize_item_tag();

DROP POLICY IF EXISTS "Authenticated users can insert tags" ON item_tags;

CREATE POLICY "Authenticated users can insert tags"
  ON item_tags FOR INSERT
  TO authenticated
  WITH CHECK (
    up_votes = 0
    AND down_votes = 0
    AND EXISTS (
      SELECT 1 FROM line_items
      JOIN receipts ON receipts.id = line_items.receipt_id
      WHERE line_items.id = item_tags.line_item_id
        AND receipts.user_id = auth.uid()
    )
  );

-- One vote per diner per dish at a restaurant, not per line item.
CREATE TABLE IF NOT EXISTS item_tag_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL,
  restaurant_name TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL,
  vote SMALLINT NOT NULL CHECK (vote IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, item_name, restaurant_name, tag)
);

ALTER TABLE item_tag_votes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own tag votes"
  ON item_tag_votes FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can cast own tag votes"
  ON item_tag_votes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can change own tag votes"
  ON item_tag_votes FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can remove own tag votes"
  ON item_tag_votes FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS item_tag_tallies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_name TEXT NOT NULL,
  restaurant_name TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL,
  up_votes INT NOT NULL DEFAULT 0,
  down_votes INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (item_name, restaurant_name, tag)
);

ALTER TABLE item_tag_tallies ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read item tag tallies"
  ON item_tag_tallies FOR SELECT
  USING (true);

CREATE OR REPLACE FUNCTION normalize_item_tag_vote()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.item_name := LOWER(REGEXP_REPLACE(TRIM(NEW.item_name), '\s+', ' ', 'g'));
  NEW.restaurant_name := LOWER(REGEXP_REPLACE(TRIM(COALESCE(NEW.restaurant_name, '')), '\s+', ' ', 'g'));
  NEW.tag := LOWER(REGEXP_REPLACE(TRIM(NEW.tag), '\s+', ' ', 'g'));
  IF NEW.item_name = '' OR NEW.tag = '' OR char_length(NEW.tag) > 24 THEN
    RAISE EXCEPTION 'Tag vote is missing a dish or a 1-24 character tag';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_item_tag_vote_before_write ON item_tag_votes;

CREATE TRIGGER normalize_item_tag_vote_before_write
  BEFORE INSERT OR UPDATE ON item_tag_votes
  FOR EACH ROW EXECUTE FUNCTION normalize_item_tag_vote();

CREATE OR REPLACE FUNCTION sync_item_tag_vote_counts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item_key TEXT;
  restaurant_key TEXT;
  tag_key TEXT;
BEGIN
  item_key := COALESCE(NEW.item_name, OLD.item_name);
  restaurant_key := COALESCE(NEW.restaurant_name, OLD.restaurant_name);
  tag_key := COALESCE(NEW.tag, OLD.tag);

  -- Lock the tally row before counting so two votes cannot each write a stale sum.
  INSERT INTO item_tag_tallies (item_name, restaurant_name, tag, up_votes, down_votes)
  VALUES (item_key, restaurant_key, tag_key, 0, 0)
  ON CONFLICT (item_name, restaurant_name, tag)
  DO UPDATE SET updated_at = item_tag_tallies.updated_at;

  UPDATE item_tag_tallies
  SET
    up_votes = (
      SELECT COUNT(DISTINCT user_id)
      FROM item_tag_votes
      WHERE item_name = item_key
        AND restaurant_name = restaurant_key
        AND tag = tag_key
        AND vote = 1
    ),
    down_votes = (
      SELECT COUNT(DISTINCT user_id)
      FROM item_tag_votes
      WHERE item_name = item_key
        AND restaurant_name = restaurant_key
        AND tag = tag_key
        AND vote = -1
    ),
    updated_at = now()
  WHERE item_name = item_key
    AND restaurant_name = restaurant_key
    AND tag = tag_key;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS sync_tag_votes ON item_tag_votes;

CREATE TRIGGER sync_tag_votes
  AFTER INSERT OR UPDATE OR DELETE ON item_tag_votes
  FOR EACH ROW EXECUTE FUNCTION sync_item_tag_vote_counts();

DROP TRIGGER IF EXISTS set_item_tag_votes_updated_at ON item_tag_votes;

CREATE TRIGGER set_item_tag_votes_updated_at
  BEFORE UPDATE ON item_tag_votes
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
