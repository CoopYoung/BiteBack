/*
  Receipt backing for the Bitter Scale uses receipts.score_backed.
  The diner cannot write that column. scan-receipt sets it through
  mark_receipt_score_backed(), which is granted only to service_role.
  image_url, image_hash, and receipt_date stay client-writable and no
  longer raise a receipt's score weight.
*/

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS score_backed BOOLEAN NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.lock_receipt_score_backed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.score_backed := false;
    ELSE
      NEW.score_backed := OLD.score_backed;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_receipt_score_backed() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_receipt_score_backed() TO service_role;

DROP TRIGGER IF EXISTS lock_receipt_score_backed ON public.receipts;
CREATE TRIGGER lock_receipt_score_backed
  BEFORE INSERT OR UPDATE ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_receipt_score_backed();

CREATE OR REPLACE FUNCTION public.mark_receipt_score_backed(
  p_receipt_id uuid,
  p_user_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_receipt_id IS NULL OR p_user_id IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.receipts
  SET score_backed = true
  WHERE id = p_receipt_id
    AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_receipt_score_backed(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_receipt_score_backed(uuid, uuid) TO service_role;

DROP FUNCTION IF EXISTS public.bitter_row_weight(uuid, text, text, date, numeric);
DROP FUNCTION IF EXISTS public.bitter_receipt_backed(text, text, date, numeric);

CREATE OR REPLACE FUNCTION public.bitter_receipt_backed(p_score_backed boolean)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(p_score_backed, false);
$$;

CREATE OR REPLACE FUNCTION public.bitter_row_weight(
  p_user_id uuid,
  p_score_backed boolean
)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT
    CASE WHEN public.bitter_receipt_backed(p_score_backed) THEN 1.0 ELSE 0.5 END
    * public.bitter_account_factor(p_user_id);
$$;

REVOKE ALL ON FUNCTION public.bitter_receipt_backed(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bitter_row_weight(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bitter_receipt_backed(boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.bitter_row_weight(uuid, boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores_compute(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  sparse_min integer := public.bitter_city_sparse_min();
  receipt_cap integer := public.bitter_user_receipt_cap();
  rating_cap integer := public.bitter_user_rating_cap();
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(872314, 1);

  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
    IF COALESCE(array_length(cities, 1), 0) = 0 THEN
      RETURN;
    END IF;
  END IF;

  DELETE FROM public.restaurant_bitter_scores
  WHERE NOT scoped OR city_key = ANY (cities);

  INSERT INTO public.restaurant_bitter_scores (
    restaurant_key, city_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, updated_at
  )
  WITH bitter_receipts AS (
    SELECT
      ranked.id,
      ranked.user_id,
      ranked.restaurant_name,
      ranked.city,
      ranked.restaurant_key,
      ranked.city_key,
      ranked.calories_per_dollar,
      ranked.weight
    FROM (
      SELECT
        r.id,
        r.user_id,
        r.restaurant_name,
        COALESCE(r.location_city, '') AS city,
        COALESCE(r.restaurant_key, '') AS restaurant_key,
        COALESCE(r.city_key, '') AS city_key,
        COALESCE(
          r.calories_per_dollar,
          CASE WHEN r.total > 0 THEN r.total_calories / r.total ELSE NULL END
        ) AS calories_per_dollar,
        public.bitter_row_weight(r.user_id, r.score_backed) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY r.user_id, COALESCE(r.restaurant_key, ''), COALESCE(r.city_key, '')
          ORDER BY
            public.bitter_row_weight(r.user_id, r.score_backed) DESC,
            r.created_at DESC,
            r.id
        ) AS user_rank
      FROM public.receipts r
      WHERE r.total > 0
        AND NOT public.is_user_hidden(r.user_id)
        AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= receipt_cap
  ),
  bitter_ratings AS (
    SELECT
      ranked.id,
      ranked.user_id,
      ranked.restaurant_key,
      ranked.city_key,
      ranked.taste,
      ranked.quality,
      ranked.portion,
      ranked.would_order_again,
      ranked.weight
    FROM (
      SELECT
        mr.id,
        mr.user_id,
        mr.restaurant_key,
        mr.city_key,
        mr.taste,
        mr.quality,
        mr.portion,
        mr.would_order_again,
        public.bitter_row_weight(mr.user_id, rec.score_backed) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id, mr.restaurant_key, mr.city_key
          ORDER BY
            public.bitter_row_weight(mr.user_id, rec.score_backed) DESC,
            mr.created_at DESC,
            mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      JOIN public.receipts rec ON rec.id = mr.receipt_id
      WHERE mr.item_key IS NULL
        AND NOT mr.score_excluded
        AND NOT public.is_user_hidden(mr.user_id)
        AND (NOT scoped OR COALESCE(mr.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= rating_cap
  ),
  bitter_restaurant_groups AS (
    SELECT
      b.restaurant_key,
      b.city_key,
      (
        SELECT x.restaurant_name
        FROM bitter_receipts x
        WHERE x.restaurant_key = b.restaurant_key
          AND x.city_key = b.city_key
        GROUP BY x.restaurant_name
        ORDER BY COUNT(*) DESC, x.restaurant_name
        LIMIT 1
      ) AS restaurant_name,
      (
        SELECT x.city
        FROM bitter_receipts x
        WHERE x.restaurant_key = b.restaurant_key
          AND x.city_key = b.city_key
        GROUP BY x.city
        ORDER BY COUNT(*) DESC, x.city
        LIMIT 1
      ) AS city,
      SUM(b.calories_per_dollar * b.weight) / NULLIF(SUM(b.weight), 0) AS avg_value,
      COUNT(*)::integer AS receipt_count,
      ARRAY_AGG(b.calories_per_dollar) AS value_samples
    FROM bitter_receipts b
    WHERE b.calories_per_dollar IS NOT NULL
    GROUP BY b.restaurant_key, b.city_key
  ),
  bitter_restaurant_raw AS (
    SELECT
      g.restaurant_key,
      g.city_key,
      g.restaurant_name,
      g.city,
      g.receipt_count,
      public.bitter_percentile(
        g.avg_value,
        ARRAY(
          SELECT peer.avg_value
          FROM bitter_restaurant_groups peer
          WHERE peer.city_key = g.city_key
        )
      ) AS value_score,
      public.bitter_scale_rating(
        SUM(mr.taste * mr.weight) FILTER (WHERE mr.taste IS NOT NULL)
        / NULLIF(SUM(mr.weight) FILTER (WHERE mr.taste IS NOT NULL), 0)
      ) AS taste_score,
      public.bitter_scale_rating(
        SUM(mr.quality * mr.weight) FILTER (WHERE mr.quality IS NOT NULL)
        / NULLIF(SUM(mr.weight) FILTER (WHERE mr.quality IS NOT NULL), 0)
      ) AS quality_score,
      public.bitter_scale_rating(
        SUM(mr.portion * mr.weight) FILTER (WHERE mr.portion IS NOT NULL)
        / NULLIF(SUM(mr.weight) FILTER (WHERE mr.portion IS NOT NULL), 0)
      ) AS portion_score,
      CASE
        WHEN COALESCE(SUM(mr.weight) FILTER (WHERE mr.would_order_again IS NOT NULL), 0) = 0 THEN NULL
        ELSE (
          100.0 * COALESCE(SUM(mr.weight) FILTER (WHERE mr.would_order_again IS TRUE), 0)
          / SUM(mr.weight) FILTER (WHERE mr.would_order_again IS NOT NULL)
        )
      END AS would_order_again_score,
      public.bitter_consistency(
        ARRAY(
          SELECT public.bitter_percentile(
            sample,
            ARRAY(
              SELECT city_sample.calories_per_dollar
              FROM bitter_receipts city_sample
              WHERE city_sample.city_key = g.city_key
                AND city_sample.calories_per_dollar IS NOT NULL
            )
          )
          FROM unnest(g.value_samples) AS sample
        ) || ARRAY(
          SELECT public.bitter_scale_rating(taste_row.taste)
          FROM bitter_ratings taste_row
          WHERE taste_row.restaurant_key = g.restaurant_key
            AND taste_row.city_key = g.city_key
            AND taste_row.taste IS NOT NULL
        )
      ) AS consistency_score,
      GREATEST(g.receipt_count, COUNT(mr.id)::integer) AS sample_count
    FROM bitter_restaurant_groups g
    LEFT JOIN bitter_ratings mr
      ON mr.restaurant_key = g.restaurant_key
     AND mr.city_key = g.city_key
    GROUP BY
      g.restaurant_key, g.city_key, g.restaurant_name, g.city,
      g.receipt_count, g.avg_value, g.value_samples
  ),
  bitter_restaurant_combined AS (
    SELECT
      raw.*,
      public.bitter_combine(
        raw.value_score, raw.taste_score, raw.quality_score,
        raw.portion_score, raw.would_order_again_score, raw.consistency_score
      ) AS raw_score
    FROM bitter_restaurant_raw raw
  )
  SELECT
    c.restaurant_key,
    c.city_key,
    COALESCE(c.restaurant_name, ''),
    COALESCE(c.city, ''),
    ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1),
    c.raw_score,
    public.bitter_band(ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1)),
    public.bitter_confidence(c.sample_count),
    c.sample_count,
    CASE WHEN c.value_score IS NULL THEN NULL ELSE ROUND(c.value_score::numeric, 1) END,
    CASE WHEN c.taste_score IS NULL THEN NULL ELSE ROUND(c.taste_score::numeric, 1) END,
    CASE WHEN c.quality_score IS NULL THEN NULL ELSE ROUND(c.quality_score::numeric, 1) END,
    CASE WHEN c.portion_score IS NULL THEN NULL ELSE ROUND(c.portion_score::numeric, 1) END,
    CASE WHEN c.would_order_again_score IS NULL THEN NULL ELSE ROUND(c.would_order_again_score::numeric, 1) END,
    CASE WHEN c.consistency_score IS NULL THEN NULL ELSE ROUND(c.consistency_score::numeric, 1) END,
    prior.prior_mean,
    public.bitter_prior_weight(),
    now()
  FROM bitter_restaurant_combined c
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN (
        SELECT COUNT(*) FROM bitter_restaurant_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      ) >= sparse_min THEN (
        SELECT AVG(city_row.raw_score)
        FROM bitter_restaurant_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      )
      ELSE (
        SELECT SUM(global_row.raw_score) / NULLIF(COUNT(global_row.raw_score), 0)
        FROM (
          SELECT global_new.raw_score
          FROM bitter_restaurant_combined global_new
          WHERE global_new.raw_score IS NOT NULL
          UNION ALL
          SELECT stored.raw_score
          FROM public.restaurant_bitter_scores stored
          WHERE scoped AND NOT (stored.city_key = ANY (cities))
        ) global_row
      )
    END AS prior_mean
  ) prior
  WHERE c.raw_score IS NOT NULL;

  DELETE FROM public.item_bitter_scores
  WHERE NOT scoped OR city_key = ANY (cities);

  INSERT INTO public.item_bitter_scores (
    restaurant_key, city_key, item_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, updated_at
  )
  WITH bitter_receipts AS (
    SELECT
      ranked.id,
      ranked.restaurant_name,
      ranked.city,
      ranked.restaurant_key,
      ranked.city_key,
      ranked.weight
    FROM (
      SELECT
        r.id,
        r.restaurant_name,
        COALESCE(r.location_city, '') AS city,
        COALESCE(r.restaurant_key, '') AS restaurant_key,
        COALESCE(r.city_key, '') AS city_key,
        public.bitter_row_weight(r.user_id, r.score_backed) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY r.user_id, COALESCE(r.restaurant_key, ''), COALESCE(r.city_key, '')
          ORDER BY
            public.bitter_row_weight(r.user_id, r.score_backed) DESC,
            r.created_at DESC,
            r.id
        ) AS user_rank
      FROM public.receipts r
      WHERE r.total > 0
        AND NOT public.is_user_hidden(r.user_id)
        AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= receipt_cap
  ),
  bitter_item_ratings AS (
    SELECT
      ranked.id,
      ranked.restaurant_key,
      ranked.city_key,
      ranked.item_key,
      ranked.taste,
      ranked.quality,
      ranked.portion,
      ranked.would_order_again,
      ranked.weight
    FROM (
      SELECT
        mr.id,
        mr.restaurant_key,
        mr.city_key,
        mr.item_key,
        mr.taste,
        mr.quality,
        mr.portion,
        mr.would_order_again,
        public.bitter_row_weight(mr.user_id, rec.score_backed) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id, mr.restaurant_key, mr.city_key, mr.item_key
          ORDER BY
            public.bitter_row_weight(mr.user_id, rec.score_backed) DESC,
            mr.created_at DESC,
            mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      JOIN public.receipts rec ON rec.id = mr.receipt_id
      WHERE mr.item_key IS NOT NULL
        AND NOT mr.score_excluded
        AND NOT public.is_user_hidden(mr.user_id)
        AND (NOT scoped OR COALESCE(mr.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= rating_cap
  ),
  bitter_item_groups AS (
    SELECT
      br.restaurant_key,
      br.city_key,
      public.item_key(li.item_name) AS item_key,
      (
        SELECT x.restaurant_name
        FROM bitter_receipts x
        WHERE x.restaurant_key = br.restaurant_key
          AND x.city_key = br.city_key
        GROUP BY x.restaurant_name
        ORDER BY COUNT(*) DESC, x.restaurant_name
        LIMIT 1
      ) AS restaurant_name,
      (
        SELECT x.city
        FROM bitter_receipts x
        WHERE x.restaurant_key = br.restaurant_key
          AND x.city_key = br.city_key
        GROUP BY x.city
        ORDER BY COUNT(*) DESC, x.city
        LIMIT 1
      ) AS city,
      SUM((li.calories / li.price) * br.weight) / NULLIF(SUM(br.weight), 0) AS avg_value,
      COUNT(*)::integer AS item_count,
      ARRAY_AGG(li.calories / li.price) AS value_samples
    FROM public.line_items li
    JOIN bitter_receipts br ON br.id = li.receipt_id
    WHERE li.price IS NOT NULL
      AND li.price > 0
      AND li.calories IS NOT NULL
      AND li.calories >= 0
      AND public.item_key(li.item_name) <> ''
    GROUP BY br.restaurant_key, br.city_key, public.item_key(li.item_name)
  ),
  bitter_item_raw AS (
    SELECT
      g.restaurant_key,
      g.city_key,
      g.item_key,
      g.restaurant_name,
      g.city,
      g.item_count,
      public.bitter_percentile(
        g.avg_value,
        ARRAY(
          SELECT peer.avg_value
          FROM bitter_item_groups peer
          WHERE peer.city_key = g.city_key
        )
      ) AS value_score,
      public.bitter_scale_rating(
        SUM(mr.taste * mr.weight) FILTER (WHERE mr.taste IS NOT NULL)
        / NULLIF(SUM(mr.weight) FILTER (WHERE mr.taste IS NOT NULL), 0)
      ) AS taste_score,
      public.bitter_scale_rating(
        SUM(mr.quality * mr.weight) FILTER (WHERE mr.quality IS NOT NULL)
        / NULLIF(SUM(mr.weight) FILTER (WHERE mr.quality IS NOT NULL), 0)
      ) AS quality_score,
      public.bitter_scale_rating(
        SUM(mr.portion * mr.weight) FILTER (WHERE mr.portion IS NOT NULL)
        / NULLIF(SUM(mr.weight) FILTER (WHERE mr.portion IS NOT NULL), 0)
      ) AS portion_score,
      CASE
        WHEN COALESCE(SUM(mr.weight) FILTER (WHERE mr.would_order_again IS NOT NULL), 0) = 0 THEN NULL
        ELSE (
          100.0 * COALESCE(SUM(mr.weight) FILTER (WHERE mr.would_order_again IS TRUE), 0)
          / SUM(mr.weight) FILTER (WHERE mr.would_order_again IS NOT NULL)
        )
      END AS would_order_again_score,
      public.bitter_consistency(
        ARRAY(
          SELECT public.bitter_percentile(
            sample,
            ARRAY(
              SELECT (li.calories / li.price)
              FROM public.line_items li
              JOIN bitter_receipts city_sample ON city_sample.id = li.receipt_id
              WHERE city_sample.city_key = g.city_key
                AND li.price > 0
                AND li.calories IS NOT NULL
            )
          )
          FROM unnest(g.value_samples) AS sample
        ) || ARRAY(
          SELECT public.bitter_scale_rating(taste_row.taste)
          FROM bitter_item_ratings taste_row
          WHERE taste_row.restaurant_key = g.restaurant_key
            AND taste_row.city_key = g.city_key
            AND taste_row.item_key = g.item_key
            AND taste_row.taste IS NOT NULL
        )
      ) AS consistency_score,
      GREATEST(g.item_count, COUNT(mr.id)::integer) AS sample_count
    FROM bitter_item_groups g
    LEFT JOIN bitter_item_ratings mr
      ON mr.restaurant_key = g.restaurant_key
     AND mr.city_key = g.city_key
     AND mr.item_key = g.item_key
    GROUP BY
      g.restaurant_key, g.city_key, g.item_key, g.restaurant_name, g.city,
      g.item_count, g.avg_value, g.value_samples
  ),
  bitter_item_combined AS (
    SELECT
      raw.*,
      public.bitter_combine(
        raw.value_score, raw.taste_score, raw.quality_score,
        raw.portion_score, raw.would_order_again_score, raw.consistency_score
      ) AS raw_score
    FROM bitter_item_raw raw
  )
  SELECT
    c.restaurant_key,
    c.city_key,
    c.item_key,
    COALESCE(c.restaurant_name, ''),
    COALESCE(c.city, ''),
    ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1),
    c.raw_score,
    public.bitter_band(ROUND(public.bitter_shrink(c.raw_score, c.sample_count, prior.prior_mean)::numeric, 1)),
    public.bitter_confidence(c.sample_count),
    c.sample_count,
    CASE WHEN c.value_score IS NULL THEN NULL ELSE ROUND(c.value_score::numeric, 1) END,
    CASE WHEN c.taste_score IS NULL THEN NULL ELSE ROUND(c.taste_score::numeric, 1) END,
    CASE WHEN c.quality_score IS NULL THEN NULL ELSE ROUND(c.quality_score::numeric, 1) END,
    CASE WHEN c.portion_score IS NULL THEN NULL ELSE ROUND(c.portion_score::numeric, 1) END,
    CASE WHEN c.would_order_again_score IS NULL THEN NULL ELSE ROUND(c.would_order_again_score::numeric, 1) END,
    CASE WHEN c.consistency_score IS NULL THEN NULL ELSE ROUND(c.consistency_score::numeric, 1) END,
    prior.prior_mean,
    public.bitter_prior_weight(),
    now()
  FROM bitter_item_combined c
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN (
        SELECT COUNT(*) FROM bitter_item_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      ) >= sparse_min THEN (
        SELECT AVG(city_row.raw_score)
        FROM bitter_item_combined city_row
        WHERE city_row.city_key = c.city_key AND city_row.raw_score IS NOT NULL
      )
      ELSE (
        SELECT SUM(global_row.raw_score) / NULLIF(COUNT(global_row.raw_score), 0)
        FROM (
          SELECT global_new.raw_score
          FROM bitter_item_combined global_new
          WHERE global_new.raw_score IS NOT NULL
          UNION ALL
          SELECT stored.raw_score
          FROM public.item_bitter_scores stored
          WHERE scoped AND NOT (stored.city_key = ANY (cities))
        ) global_row
      )
    END AS prior_mean
  ) prior
  WHERE c.raw_score IS NOT NULL;

  IF scoped THEN
    UPDATE public.restaurant_bitter_scores s
    SET
      score = ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1),
      band = public.bitter_band(ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1)),
      prior_mean = g.prior_mean,
      updated_at = now()
    FROM (
      SELECT AVG(raw_score) AS prior_mean
      FROM public.restaurant_bitter_scores
    ) g
    WHERE NOT (s.city_key = ANY (cities))
      AND (
        SELECT COUNT(*)
        FROM public.restaurant_bitter_scores c
        WHERE c.city_key = s.city_key
      ) < sparse_min
      AND s.prior_mean IS DISTINCT FROM g.prior_mean;

    UPDATE public.item_bitter_scores s
    SET
      score = ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1),
      band = public.bitter_band(ROUND(public.bitter_shrink(s.raw_score, s.sample_count, g.prior_mean)::numeric, 1)),
      prior_mean = g.prior_mean,
      updated_at = now()
    FROM (
      SELECT AVG(raw_score) AS prior_mean
      FROM public.item_bitter_scores
    ) g
    WHERE NOT (s.city_key = ANY (cities))
      AND (
        SELECT COUNT(*)
        FROM public.item_bitter_scores c
        WHERE c.city_key = s.city_key
      ) < sparse_min
      AND s.prior_mean IS DISTINCT FROM g.prior_mean;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores_compute(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores_compute(text[]) TO service_role;

SELECT public.refresh_bitter_scores();
