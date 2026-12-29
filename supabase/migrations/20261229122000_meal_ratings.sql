/*
  Multi-dimension meal ratings for taste, quality, and portion.

  A diner can rate only their own saved receipt (total > 0). One
  whole-meal row per diner per receipt, and one row per line item.
  restaurant_key, city_key, and item_key are copied from the receipt
  in a trigger. Client-supplied keys are ignored.

  Owners have full CRUD on their own rows. Other diners cannot read
  individual ratings. Public reads go through the aggregate functions,
  which skip hidden authors and diners the caller has blocked.

  Rating inserts share the write-rate lock. Thirty ratings in an hour
  is the cap. Updates do not count.
*/

CREATE OR REPLACE FUNCTION public.item_key(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT LOWER(TRIM(COALESCE(p_name, '')));
$$;

REVOKE ALL ON FUNCTION public.item_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.item_key(text) TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.meal_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  receipt_id UUID NOT NULL REFERENCES public.receipts(id) ON DELETE CASCADE,
  line_item_id UUID REFERENCES public.line_items(id) ON DELETE CASCADE,
  restaurant_key TEXT NOT NULL DEFAULT '',
  city_key TEXT NOT NULL DEFAULT '',
  item_key TEXT,
  taste SMALLINT,
  quality SMALLINT,
  portion SMALLINT,
  would_order_again BOOLEAN,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT meal_ratings_taste_range CHECK (taste IS NULL OR taste BETWEEN 1 AND 5),
  CONSTRAINT meal_ratings_quality_range CHECK (quality IS NULL OR quality BETWEEN 1 AND 5),
  CONSTRAINT meal_ratings_portion_range CHECK (portion IS NULL OR portion BETWEEN 1 AND 5),
  CONSTRAINT meal_ratings_one_dimension CHECK (
    taste IS NOT NULL OR quality IS NOT NULL OR portion IS NOT NULL
  ),
  CONSTRAINT meal_ratings_note_len CHECK (note IS NULL OR char_length(note) <= 280),
  CONSTRAINT meal_ratings_item_key_scope CHECK (
    (line_item_id IS NULL AND item_key IS NULL)
    OR (line_item_id IS NOT NULL AND item_key IS NOT NULL AND item_key <> '')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS meal_ratings_meal_uidx
  ON public.meal_ratings (user_id, receipt_id)
  WHERE line_item_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS meal_ratings_item_uidx
  ON public.meal_ratings (user_id, line_item_id)
  WHERE line_item_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS meal_ratings_restaurant_city_idx
  ON public.meal_ratings (restaurant_key, city_key);

CREATE INDEX IF NOT EXISTS meal_ratings_restaurant_city_item_idx
  ON public.meal_ratings (restaurant_key, city_key, item_key);

CREATE INDEX IF NOT EXISTS meal_ratings_receipt_idx
  ON public.meal_ratings (receipt_id);

CREATE INDEX IF NOT EXISTS meal_ratings_user_idx
  ON public.meal_ratings (user_id);

ALTER TABLE public.meal_ratings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can read own meal ratings"
  ON public.meal_ratings FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Owners can insert own meal ratings"
  ON public.meal_ratings FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners can update own meal ratings"
  ON public.meal_ratings FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners can delete own meal ratings"
  ON public.meal_ratings FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.meal_ratings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.meal_ratings TO authenticated;
GRANT ALL ON TABLE public.meal_ratings TO service_role;

CREATE OR REPLACE FUNCTION public.prepare_meal_rating()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_owner UUID;
  receipt_total NUMERIC;
  receipt_restaurant_key TEXT;
  receipt_city_key TEXT;
  line_receipt UUID;
  line_name TEXT;
BEGIN
  -- A rating stays attached to its original receipt, item, and author.
  -- Restore those values before deriving keys so the keys always match.
  IF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    NEW.receipt_id := OLD.receipt_id;
    NEW.line_item_id := OLD.line_item_id;
    NEW.user_id := OLD.user_id;
  END IF;

  IF auth.role() = 'authenticated' THEN
    NEW.user_id := auth.uid();
  END IF;

  IF NEW.user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to rate a meal';
  END IF;

  SELECT r.user_id, r.total, r.restaurant_key, r.city_key
    INTO receipt_owner, receipt_total, receipt_restaurant_key, receipt_city_key
  FROM public.receipts r
  WHERE r.id = NEW.receipt_id;

  IF receipt_owner IS NULL THEN
    RAISE EXCEPTION 'Receipt not found';
  END IF;

  IF receipt_owner IS DISTINCT FROM NEW.user_id THEN
    RAISE EXCEPTION 'You can only rate your own receipt';
  END IF;

  IF receipt_total IS NULL OR receipt_total <= 0 THEN
    RAISE EXCEPTION 'Save the receipt before rating it';
  END IF;

  NEW.restaurant_key := COALESCE(receipt_restaurant_key, '');
  NEW.city_key := COALESCE(receipt_city_key, '');

  IF NEW.line_item_id IS NULL THEN
    NEW.item_key := NULL;
  ELSE
    SELECT li.receipt_id, li.item_name
      INTO line_receipt, line_name
    FROM public.line_items li
    WHERE li.id = NEW.line_item_id;

    IF line_receipt IS NULL OR line_receipt IS DISTINCT FROM NEW.receipt_id THEN
      RAISE EXCEPTION 'Line item does not belong to this receipt';
    END IF;

    NEW.item_key := public.item_key(line_name);
    IF NEW.item_key = '' THEN
      RAISE EXCEPTION 'Line item name is required';
    END IF;
  END IF;

  IF NEW.note IS NOT NULL THEN
    NEW.note := NULLIF(BTRIM(NEW.note), '');
    IF NEW.note IS NOT NULL AND char_length(NEW.note) > 280 THEN
      RAISE EXCEPTION 'Note is too long';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_meal_rating() FROM PUBLIC;

DROP TRIGGER IF EXISTS prepare_meal_rating ON public.meal_ratings;
CREATE TRIGGER prepare_meal_rating
  BEFORE INSERT OR UPDATE ON public.meal_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_meal_rating();

CREATE OR REPLACE FUNCTION public.refresh_meal_rating_keys()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'receipts' THEN
    UPDATE public.meal_ratings
    SET
      restaurant_key = COALESCE(NEW.restaurant_key, ''),
      city_key = COALESCE(NEW.city_key, '')
    WHERE receipt_id = NEW.id;
  ELSIF TG_TABLE_NAME = 'line_items' THEN
    UPDATE public.meal_ratings
    SET item_key = public.item_key(NEW.item_name)
    WHERE line_item_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_meal_rating_keys() FROM PUBLIC;

DROP TRIGGER IF EXISTS refresh_meal_rating_keys_receipt ON public.receipts;
CREATE TRIGGER refresh_meal_rating_keys_receipt
  AFTER UPDATE OF restaurant_name, location_city ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.refresh_meal_rating_keys();

DROP TRIGGER IF EXISTS refresh_meal_rating_keys_item ON public.line_items;
CREATE TRIGGER refresh_meal_rating_keys_item
  AFTER UPDATE OF item_name ON public.line_items
  FOR EACH ROW
  EXECUTE FUNCTION public.refresh_meal_rating_keys();

DO $$
DECLARE
  cname text;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    WHERE con.conrelid = 'public.write_events'::regclass
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE public.write_events DROP CONSTRAINT %I', cname);
  END LOOP;
END $$;

ALTER TABLE public.write_events
  ADD CONSTRAINT write_events_kind_check
  CHECK (kind IN ('post', 'comment', 'like', 'follow', 'report', 'rating'));

CREATE OR REPLACE FUNCTION public.enforce_write_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  recent INT;
  cap INT;
  actor UUID;
  write_kind TEXT;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'posts' THEN
    actor := NEW.user_id;
    write_kind := 'post';
    cap := 10;
  ELSIF TG_TABLE_NAME = 'post_comments' THEN
    actor := NEW.user_id;
    write_kind := 'comment';
    cap := 30;
  ELSIF TG_TABLE_NAME = 'post_likes' THEN
    actor := NEW.user_id;
    write_kind := 'like';
    cap := 60;
  ELSIF TG_TABLE_NAME = 'user_follows' THEN
    actor := NEW.follower_id;
    write_kind := 'follow';
    cap := 30;
  ELSIF TG_TABLE_NAME = 'content_reports' THEN
    actor := NEW.reporter_id;
    write_kind := 'report';
    cap := 20;
  ELSIF TG_TABLE_NAME = 'meal_ratings' THEN
    actor := NEW.user_id;
    write_kind := 'rating';
    cap := 30;
  ELSE
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(actor::text),
    pg_catalog.hashtext(write_kind)
  );

  DELETE FROM public.write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at <= now() - interval '1 hour';

  SELECT count(*) INTO recent
  FROM public.write_events
  WHERE user_id = actor
    AND kind = write_kind
    AND created_at > now() - interval '1 hour';

  IF recent >= cap THEN
    RAISE EXCEPTION 'Too many writes. Try again later.';
  END IF;

  INSERT INTO public.write_events (user_id, kind) VALUES (actor, write_kind);
  RETURN NEW;
END;
$$;

-- Sorts after prepare_meal_rating so user_id is auth.uid() first.
DROP TRIGGER IF EXISTS rate_limit_meal_rating ON public.meal_ratings;
CREATE TRIGGER rate_limit_meal_rating
  BEFORE INSERT ON public.meal_ratings
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

REVOKE ALL ON FUNCTION public.enforce_write_rate_limit() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.meal_rating_visible(p_author uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    NOT public.is_user_hidden(p_author)
    AND NOT EXISTS (
      SELECT 1
      FROM public.user_blocks b
      WHERE b.blocker_id = auth.uid()
        AND b.blocked_id = p_author
    );
$$;

REVOKE ALL ON FUNCTION public.meal_rating_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.meal_rating_visible(uuid) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_restaurant_rating_summary(
  p_restaurant text,
  p_city text DEFAULT ''
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  rating_count integer,
  avg_taste numeric,
  avg_quality numeric,
  avg_portion numeric,
  would_order_again_pct numeric,
  last_rated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.restaurant_key(p_restaurant) AS restaurant_key,
    CASE
      WHEN public.city_key(p_city) = '' THEN ''
      ELSE public.city_key(p_city)
    END AS city_key,
    COUNT(*)::integer AS rating_count,
    CASE WHEN COUNT(r.taste) = 0 THEN NULL ELSE ROUND(AVG(r.taste)::numeric, 1) END AS avg_taste,
    CASE WHEN COUNT(r.quality) = 0 THEN NULL ELSE ROUND(AVG(r.quality)::numeric, 1) END AS avg_quality,
    CASE WHEN COUNT(r.portion) = 0 THEN NULL ELSE ROUND(AVG(r.portion)::numeric, 1) END AS avg_portion,
    CASE
      WHEN COUNT(r.would_order_again) = 0 THEN NULL
      ELSE ROUND(
        (100.0 * COUNT(*) FILTER (WHERE r.would_order_again IS TRUE)
          / COUNT(r.would_order_again))::numeric,
        0
      )
    END AS would_order_again_pct,
    MAX(r.updated_at) AS last_rated_at
  FROM public.meal_ratings r
  WHERE r.restaurant_key = public.restaurant_key(p_restaurant)
    AND public.meal_rating_visible(r.user_id)
    AND (
      public.city_key(p_city) = ''
      OR r.city_key = public.city_key(p_city)
    );
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_rating_summary(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_restaurant_rating_summary(text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_item_rating_summaries(
  p_restaurant text,
  p_city text DEFAULT ''
)
RETURNS TABLE (
  item_key text,
  rating_count integer,
  avg_taste numeric,
  avg_quality numeric,
  avg_portion numeric,
  would_order_again_pct numeric,
  last_rated_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    r.item_key,
    COUNT(*)::integer AS rating_count,
    CASE WHEN COUNT(r.taste) = 0 THEN NULL ELSE ROUND(AVG(r.taste)::numeric, 1) END AS avg_taste,
    CASE WHEN COUNT(r.quality) = 0 THEN NULL ELSE ROUND(AVG(r.quality)::numeric, 1) END AS avg_quality,
    CASE WHEN COUNT(r.portion) = 0 THEN NULL ELSE ROUND(AVG(r.portion)::numeric, 1) END AS avg_portion,
    CASE
      WHEN COUNT(r.would_order_again) = 0 THEN NULL
      ELSE ROUND(
        (100.0 * COUNT(*) FILTER (WHERE r.would_order_again IS TRUE)
          / COUNT(r.would_order_again))::numeric,
        0
      )
    END AS would_order_again_pct,
    MAX(r.updated_at) AS last_rated_at
  FROM public.meal_ratings r
  WHERE r.restaurant_key = public.restaurant_key(p_restaurant)
    AND r.item_key IS NOT NULL
    AND public.meal_rating_visible(r.user_id)
    AND (
      public.city_key(p_city) = ''
      OR r.city_key = public.city_key(p_city)
    )
  GROUP BY r.item_key
  ORDER BY r.item_key;
$$;

REVOKE ALL ON FUNCTION public.get_item_rating_summaries(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_item_rating_summaries(text, text) TO anon, authenticated, service_role;

-- Editing a saved receipt replaces its item list. Keep retained line items
-- under their existing IDs so item ratings and notes survive the edit.
CREATE OR REPLACE FUNCTION public.replace_receipt_line_items(
  p_receipt_id UUID,
  p_items JSONB
)
RETURNS SETOF public.line_items
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  incoming JSONB;
  mapping JSONB;
  used UUID[] := ARRAY[]::UUID[];
  item JSONB;
  idx INTEGER;
  matched UUID;
  saved public.line_items%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  PERFORM 1 FROM public.receipts r
  WHERE r.id = p_receipt_id
    AND r.user_id = auth.uid()
    AND r.total > 0
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not allowed';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'previous_id', e.value ->> 'id',
        'item_name', TRIM(x.item_name),
        'price', x.price,
        'quantity', COALESCE(x.quantity, 1),
        'calories', x.calories,
        'protein_g', x.protein_g,
        'carbs_g', x.carbs_g,
        'fat_g', x.fat_g,
        'matched_confidence', x.matched_confidence
      ) ORDER BY e.ord
    ),
    '[]'::jsonb
  )
  INTO incoming
  FROM jsonb_array_elements(COALESCE(p_items, '[]'::jsonb))
       WITH ORDINALITY AS e(value, ord)
  CROSS JOIN LATERAL jsonb_to_record(e.value) AS x(
    item_name TEXT,
    price NUMERIC,
    quantity INT,
    calories INT,
    protein_g NUMERIC,
    carbs_g NUMERIC,
    fat_g NUMERIC,
    matched_confidence NUMERIC
  )
  WHERE TRIM(COALESCE(x.item_name, '')) <> ''
    AND x.price IS NOT NULL
    AND x.price > 0;

  SELECT COALESCE(jsonb_agg('null'::jsonb), '[]'::jsonb)
  INTO mapping
  FROM jsonb_array_elements(incoming);

  -- Prefer the original item ID so renaming an item keeps its rating.
  FOR idx IN 0 .. jsonb_array_length(incoming) - 1 LOOP
    item := incoming -> idx;
    matched := NULL;
    SELECT li.id INTO matched
    FROM public.line_items li
    WHERE li.receipt_id = p_receipt_id
      AND li.id::text = item ->> 'previous_id'
      AND NOT (li.id = ANY(used))
    LIMIT 1;

    IF matched IS NOT NULL THEN
      used := array_append(used, matched);
      mapping := jsonb_set(mapping, ARRAY[idx::text], to_jsonb(matched::text));
    END IF;
  END LOOP;

  -- Clients that do not send an ID are matched by item name.
  FOR idx IN 0 .. jsonb_array_length(incoming) - 1 LOOP
    CONTINUE WHEN jsonb_typeof(mapping -> idx) <> 'null';
    item := incoming -> idx;
    CONTINUE WHEN item ->> 'previous_id' IS NOT NULL;
    matched := NULL;
    SELECT li.id INTO matched
    FROM public.line_items li
    WHERE li.receipt_id = p_receipt_id
      AND public.item_key(li.item_name) = public.item_key(item ->> 'item_name')
      AND NOT (li.id = ANY(used))
    ORDER BY li.created_at, li.ctid
    LIMIT 1;

    IF matched IS NOT NULL THEN
      used := array_append(used, matched);
      mapping := jsonb_set(mapping, ARRAY[idx::text], to_jsonb(matched::text));
    END IF;
  END LOOP;

  DELETE FROM public.line_items li
  WHERE li.receipt_id = p_receipt_id
    AND NOT (li.id = ANY(used));

  FOR idx IN 0 .. jsonb_array_length(incoming) - 1 LOOP
    item := incoming -> idx;
    matched := (mapping ->> idx)::uuid;

    IF matched IS NOT NULL THEN
      UPDATE public.line_items li
      SET item_name = item ->> 'item_name',
          price = (item ->> 'price')::numeric,
          quantity = (item ->> 'quantity')::integer,
          calories = (item ->> 'calories')::integer,
          protein_g = (item ->> 'protein_g')::numeric,
          carbs_g = (item ->> 'carbs_g')::numeric,
          fat_g = (item ->> 'fat_g')::numeric,
          nutrition_api_id = NULL,
          matched_confidence = (item ->> 'matched_confidence')::numeric,
          created_at = now()
      WHERE li.id = matched
      RETURNING li.* INTO saved;
    ELSE
      INSERT INTO public.line_items (
        receipt_id, item_name, price, quantity, calories,
        protein_g, carbs_g, fat_g, matched_confidence
      ) VALUES (
        p_receipt_id,
        item ->> 'item_name',
        (item ->> 'price')::numeric,
        (item ->> 'quantity')::integer,
        (item ->> 'calories')::integer,
        (item ->> 'protein_g')::numeric,
        (item ->> 'carbs_g')::numeric,
        (item ->> 'fat_g')::numeric,
        (item ->> 'matched_confidence')::numeric
      )
      RETURNING * INTO saved;
    END IF;
    RETURN NEXT saved;
  END LOOP;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_receipt_line_items(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_receipt_line_items(UUID, JSONB) TO authenticated;
