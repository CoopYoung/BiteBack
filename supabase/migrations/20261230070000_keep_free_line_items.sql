/*
  Keep free receipt items (price >= 0) when a saved receipt is rewritten.
  Zero-price rows stay on the receipt, but crowd medians, weekly prices,
  and item calories-per-dollar math still skip them.

  replace_receipt_line_items is redefined from the latest body in
  20261229122000_meal_ratings.sql. refresh_item_crowd is redefined from
  20261229100000_restaurant_city_keys.sql.
*/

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
    AND x.price >= 0;

  SELECT COALESCE(jsonb_agg('null'::jsonb), '[]'::jsonb)
  INTO mapping
  FROM jsonb_array_elements(incoming);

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
GRANT EXECUTE ON FUNCTION public.replace_receipt_line_items(UUID, JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.refresh_item_crowd(
  p_item TEXT,
  p_restaurant_key TEXT,
  p_city_key TEXT,
  p_week DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  display_restaurant TEXT;
  display_city TEXT;
BEGIN
  IF p_item IS NULL THEN
    RETURN;
  END IF;

  SELECT COALESCE(
    (
      SELECT r.restaurant_name
      FROM receipts r
      WHERE r.restaurant_key = COALESCE(p_restaurant_key, '')
        AND r.city_key = COALESCE(p_city_key, '')
        AND r.total > 0
      GROUP BY r.restaurant_name
      ORDER BY COUNT(*) DESC, r.restaurant_name
      LIMIT 1
    ),
    ''
  )
  INTO display_restaurant;

  SELECT COALESCE(
    (
      SELECT COALESCE(r.location_city, '')
      FROM receipts r
      WHERE r.restaurant_key = COALESCE(p_restaurant_key, '')
        AND r.city_key = COALESCE(p_city_key, '')
        AND r.total > 0
      GROUP BY COALESCE(r.location_city, '')
      ORDER BY COUNT(*) DESC, COALESCE(r.location_city, '')
      LIMIT 1
    ),
    ''
  )
  INTO display_city;

  DELETE FROM item_medians
  WHERE item_name = p_item
    AND restaurant_key = COALESCE(p_restaurant_key, '')
    AND city_key = COALESCE(p_city_key, '');

  INSERT INTO item_medians (
    item_name,
    restaurant_name,
    restaurant_key,
    city,
    city_key,
    median_price,
    average_price,
    median_calories,
    sample_count
  )
  SELECT
    LOWER(TRIM(li.item_name)),
    display_restaurant,
    COALESCE(p_restaurant_key, ''),
    display_city,
    COALESCE(p_city_key, ''),
    ROUND(AVG(li.price), 2),
    ROUND(AVG(li.price), 2),
    COALESCE(ROUND(AVG(li.calories))::INT, 0),
    COUNT(*)::INT
  FROM line_items li
  JOIN receipts r ON r.id = li.receipt_id
  WHERE LOWER(TRIM(li.item_name)) = p_item
    AND r.restaurant_key = COALESCE(p_restaurant_key, '')
    AND r.city_key = COALESCE(p_city_key, '')
    AND r.total > 0
    AND li.price IS NOT NULL
    AND li.price > 0
  GROUP BY 1;

  IF p_item = '' OR p_week IS NULL THEN
    RETURN;
  END IF;

  DELETE FROM item_price_history
  WHERE item_name = p_item
    AND restaurant_key = COALESCE(p_restaurant_key, '')
    AND city_key = COALESCE(p_city_key, '')
    AND week_start = p_week;

  INSERT INTO item_price_history (
    item_name,
    restaurant_name,
    restaurant_key,
    city,
    city_key,
    week_start,
    average_price,
    sample_count
  )
  SELECT
    LOWER(TRIM(li.item_name)),
    display_restaurant,
    COALESCE(p_restaurant_key, ''),
    display_city,
    COALESCE(p_city_key, ''),
    date_trunc('week', COALESCE(r.created_at, now()))::date,
    ROUND(AVG(li.price), 2),
    COUNT(*)::INT
  FROM line_items li
  JOIN receipts r ON r.id = li.receipt_id
  WHERE LOWER(TRIM(li.item_name)) = p_item
    AND r.restaurant_key = COALESCE(p_restaurant_key, '')
    AND r.city_key = COALESCE(p_city_key, '')
    AND date_trunc('week', COALESCE(r.created_at, now()))::date = p_week
    AND r.total > 0
    AND li.price IS NOT NULL
    AND li.price > 0
  GROUP BY 1, 6;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_item_crowd(TEXT, TEXT, TEXT, DATE) FROM PUBLIC, anon, authenticated;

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
  IF NEW.price IS NULL OR NEW.price <= 0 THEN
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
  IF item_key = '' OR NEW.price IS NULL OR NEW.price <= 0 THEN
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
