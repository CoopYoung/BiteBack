/*
  Bitter Scale: a 0-100 restaurant and item score.

  Components and weights: value 30 (calories-per-dollar percentile in
  the same city_key), taste 25, quality 20, portion 10, would-order-again
  10, consistency 5. Missing components drop out and the remaining
  weights are re-normalized. The raw score shrinks toward the city mean,
  or the global mean when the city has fewer than
  bitter_city_sparse_min() scored rows. Prior weight is
  bitter_prior_weight(). Sample count and confidence (low / med / high)
  are stored with the score.

  Public reads are aggregates only. Individual receipts, line items, and
  ratings stay private. Hidden authors are excluded from the stored
  inputs. Blocks are per-viewer, so the stored score cannot honor them;
  live rating summaries still skip diners the caller blocked.

  Refresh follows the crowd-aggregate pattern: triggers rebuild the
  affected city after a receipt, line item, rating, or hidden-author
  change. Clients cannot write the score tables.
*/

CREATE OR REPLACE FUNCTION public.bitter_prior_weight()
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 8::numeric;
$$;

CREATE OR REPLACE FUNCTION public.bitter_city_sparse_min()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 5;
$$;

CREATE OR REPLACE FUNCTION public.bitter_confidence_med_min()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 5;
$$;

CREATE OR REPLACE FUNCTION public.bitter_confidence_high_min()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 15;
$$;

REVOKE ALL ON FUNCTION public.bitter_prior_weight() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_city_sparse_min() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_confidence_med_min() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_confidence_high_min() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bitter_prior_weight() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bitter_city_sparse_min() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bitter_confidence_med_min() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bitter_confidence_high_min() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.bitter_scale_rating(p_value numeric)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_value IS NULL OR p_value < 1 OR p_value > 5 THEN NULL
    ELSE ((p_value - 1) / 4.0) * 100
  END;
$$;

CREATE OR REPLACE FUNCTION public.bitter_percentile(p_value numeric, p_peers numeric[])
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer;
  below integer := 0;
  equal integer := 0;
  peer numeric;
BEGIN
  IF p_value IS NULL OR p_peers IS NULL THEN
    RETURN NULL;
  END IF;
  n := COALESCE(array_length(p_peers, 1), 0);
  IF n = 0 THEN
    RETURN NULL;
  END IF;
  IF n = 1 THEN
    RETURN 50;
  END IF;
  FOREACH peer IN ARRAY p_peers LOOP
    IF peer < p_value THEN
      below := below + 1;
    ELSIF peer = p_value THEN
      equal := equal + 1;
    END IF;
  END LOOP;
  RETURN (100.0 * (below + 0.5 * GREATEST(equal - 1, 0))) / (n - 1);
END;
$$;

CREATE OR REPLACE FUNCTION public.bitter_consistency(p_values numeric[])
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
DECLARE
  n integer;
  mean numeric;
  variance numeric := 0;
  sample numeric;
BEGIN
  n := COALESCE(array_length(p_values, 1), 0);
  IF n < 2 THEN
    RETURN NULL;
  END IF;
  SELECT AVG(v) INTO mean FROM unnest(p_values) AS v;
  FOREACH sample IN ARRAY p_values LOOP
    variance := variance + (sample - mean) ^ 2;
  END LOOP;
  variance := variance / (n - 1);
  RETURN GREATEST(0, LEAST(100, 100 - 2 * SQRT(variance)));
END;
$$;

CREATE OR REPLACE FUNCTION public.bitter_combine(
  p_value numeric,
  p_taste numeric,
  p_quality numeric,
  p_portion numeric,
  p_again numeric,
  p_consistency numeric
)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
DECLARE
  weighted numeric := 0;
  weight_sum numeric := 0;
BEGIN
  IF p_value IS NOT NULL THEN
    weighted := weighted + GREATEST(0, LEAST(100, p_value)) * 30;
    weight_sum := weight_sum + 30;
  END IF;
  IF p_taste IS NOT NULL THEN
    weighted := weighted + GREATEST(0, LEAST(100, p_taste)) * 25;
    weight_sum := weight_sum + 25;
  END IF;
  IF p_quality IS NOT NULL THEN
    weighted := weighted + GREATEST(0, LEAST(100, p_quality)) * 20;
    weight_sum := weight_sum + 20;
  END IF;
  IF p_portion IS NOT NULL THEN
    weighted := weighted + GREATEST(0, LEAST(100, p_portion)) * 10;
    weight_sum := weight_sum + 10;
  END IF;
  IF p_again IS NOT NULL THEN
    weighted := weighted + GREATEST(0, LEAST(100, p_again)) * 10;
    weight_sum := weight_sum + 10;
  END IF;
  IF p_consistency IS NOT NULL THEN
    weighted := weighted + GREATEST(0, LEAST(100, p_consistency)) * 5;
    weight_sum := weight_sum + 5;
  END IF;
  IF weight_sum = 0 THEN
    RETURN NULL;
  END IF;
  RETURN weighted / weight_sum;
END;
$$;

CREATE OR REPLACE FUNCTION public.bitter_shrink(
  p_raw numeric,
  p_sample_count integer,
  p_prior numeric
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_raw IS NULL THEN NULL
    WHEN p_prior IS NULL THEN p_raw
    ELSE (
      (GREATEST(COALESCE(p_sample_count, 0), 0) * p_raw)
      + (public.bitter_prior_weight() * p_prior)
    ) / (GREATEST(COALESCE(p_sample_count, 0), 0) + public.bitter_prior_weight())
  END;
$$;

CREATE OR REPLACE FUNCTION public.bitter_confidence(p_sample_count integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN COALESCE(p_sample_count, 0) >= public.bitter_confidence_high_min() THEN 'high'
    WHEN COALESCE(p_sample_count, 0) >= public.bitter_confidence_med_min() THEN 'med'
    ELSE 'low'
  END;
$$;

CREATE OR REPLACE FUNCTION public.bitter_band(p_score numeric)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_score IS NULL THEN NULL
    WHEN p_score >= 80 THEN 'sweet'
    WHEN p_score >= 60 THEN 'solid'
    WHEN p_score >= 40 THEN 'meh'
    ELSE 'bitter'
  END;
$$;

REVOKE ALL ON FUNCTION public.bitter_scale_rating(numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_percentile(numeric, numeric[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_consistency(numeric[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_combine(numeric, numeric, numeric, numeric, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_shrink(numeric, integer, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_confidence(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bitter_band(numeric) FROM PUBLIC;

CREATE TABLE IF NOT EXISTS public.restaurant_bitter_scores (
  restaurant_key TEXT NOT NULL,
  city_key TEXT NOT NULL,
  restaurant_name TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  score NUMERIC NOT NULL,
  raw_score NUMERIC NOT NULL,
  band TEXT NOT NULL CHECK (band IN ('sweet', 'solid', 'meh', 'bitter')),
  confidence TEXT NOT NULL CHECK (confidence IN ('low', 'med', 'high')),
  sample_count INTEGER NOT NULL DEFAULT 0,
  value_score NUMERIC,
  taste_score NUMERIC,
  quality_score NUMERIC,
  portion_score NUMERIC,
  would_order_again_score NUMERIC,
  consistency_score NUMERIC,
  prior_mean NUMERIC,
  prior_weight NUMERIC NOT NULL DEFAULT 8,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_key, city_key)
);

CREATE TABLE IF NOT EXISTS public.item_bitter_scores (
  restaurant_key TEXT NOT NULL,
  city_key TEXT NOT NULL,
  item_key TEXT NOT NULL,
  restaurant_name TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  score NUMERIC NOT NULL,
  raw_score NUMERIC NOT NULL,
  band TEXT NOT NULL CHECK (band IN ('sweet', 'solid', 'meh', 'bitter')),
  confidence TEXT NOT NULL CHECK (confidence IN ('low', 'med', 'high')),
  sample_count INTEGER NOT NULL DEFAULT 0,
  value_score NUMERIC,
  taste_score NUMERIC,
  quality_score NUMERIC,
  portion_score NUMERIC,
  would_order_again_score NUMERIC,
  consistency_score NUMERIC,
  prior_mean NUMERIC,
  prior_weight NUMERIC NOT NULL DEFAULT 8,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (restaurant_key, city_key, item_key)
);

CREATE INDEX IF NOT EXISTS restaurant_bitter_scores_city_idx
  ON public.restaurant_bitter_scores (city_key);

CREATE INDEX IF NOT EXISTS item_bitter_scores_restaurant_city_idx
  ON public.item_bitter_scores (restaurant_key, city_key);

ALTER TABLE public.restaurant_bitter_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_bitter_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read restaurant bitter scores"
  ON public.restaurant_bitter_scores FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Anyone can read item bitter scores"
  ON public.item_bitter_scores FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE ALL ON TABLE public.restaurant_bitter_scores FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.item_bitter_scores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.restaurant_bitter_scores TO anon, authenticated;
GRANT SELECT ON TABLE public.item_bitter_scores TO anon, authenticated;
GRANT ALL ON TABLE public.restaurant_bitter_scores TO service_role;
GRANT ALL ON TABLE public.item_bitter_scores TO service_role;

-- p_city_keys NULL rebuilds every city (migration backfill and hidden-author
-- changes, which can touch any city). Otherwise only those cities are
-- recomputed, plus sparse cities whose prior is the global mean.
DROP FUNCTION IF EXISTS public.refresh_bitter_scores();

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  sparse_min integer := public.bitter_city_sparse_min();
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

  DROP TABLE IF EXISTS bitter_receipts;
  DROP TABLE IF EXISTS bitter_restaurant_groups;
  DROP TABLE IF EXISTS bitter_item_groups;
  DROP TABLE IF EXISTS bitter_restaurant_raw;
  DROP TABLE IF EXISTS bitter_item_raw;
  DROP TABLE IF EXISTS bitter_restaurant_combined;
  DROP TABLE IF EXISTS bitter_item_combined;

  CREATE TEMP TABLE bitter_receipts ON COMMIT DROP AS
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
    ) AS calories_per_dollar
  FROM public.receipts r
  WHERE r.total > 0
    AND NOT public.is_user_hidden(r.user_id)
    AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities));

  CREATE TEMP TABLE bitter_restaurant_groups ON COMMIT DROP AS
  SELECT
    restaurant_key,
    city_key,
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
    AVG(calories_per_dollar) AS avg_value,
    COUNT(*)::integer AS receipt_count,
    ARRAY_AGG(calories_per_dollar) AS value_samples
  FROM bitter_receipts b
  WHERE calories_per_dollar IS NOT NULL
  GROUP BY restaurant_key, city_key;

  CREATE TEMP TABLE bitter_item_groups ON COMMIT DROP AS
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
    AVG(li.calories / li.price) AS avg_value,
    COUNT(*)::integer AS item_count,
    ARRAY_AGG(li.calories / li.price) AS value_samples
  FROM public.line_items li
  JOIN bitter_receipts br ON br.id = li.receipt_id
  WHERE li.price IS NOT NULL
    AND li.price > 0
    AND li.calories IS NOT NULL
    AND li.calories >= 0
    AND public.item_key(li.item_name) <> ''
  GROUP BY br.restaurant_key, br.city_key, public.item_key(li.item_name);

  CREATE TEMP TABLE bitter_restaurant_raw ON COMMIT DROP AS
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
    public.bitter_scale_rating(AVG(mr.taste)) AS taste_score,
    public.bitter_scale_rating(AVG(mr.quality)) AS quality_score,
    public.bitter_scale_rating(AVG(mr.portion)) AS portion_score,
    CASE
      WHEN COUNT(mr.would_order_again) = 0 THEN NULL
      ELSE (100.0 * COUNT(*) FILTER (WHERE mr.would_order_again IS TRUE)
        / COUNT(mr.would_order_again))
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
        FROM public.meal_ratings taste_row
        WHERE taste_row.restaurant_key = g.restaurant_key
          AND taste_row.city_key = g.city_key
          AND taste_row.item_key IS NULL
          AND taste_row.taste IS NOT NULL
          AND NOT public.is_user_hidden(taste_row.user_id)
      )
    ) AS consistency_score,
    GREATEST(g.receipt_count, COUNT(mr.id)::integer) AS sample_count
  FROM bitter_restaurant_groups g
  LEFT JOIN public.meal_ratings mr
    ON mr.restaurant_key = g.restaurant_key
   AND mr.city_key = g.city_key
   AND mr.item_key IS NULL
   AND NOT public.is_user_hidden(mr.user_id)
  GROUP BY
    g.restaurant_key,
    g.city_key,
    g.restaurant_name,
    g.city,
    g.receipt_count,
    g.avg_value,
    g.value_samples;

  CREATE TEMP TABLE bitter_item_raw ON COMMIT DROP AS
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
    public.bitter_scale_rating(AVG(mr.taste)) AS taste_score,
    public.bitter_scale_rating(AVG(mr.quality)) AS quality_score,
    public.bitter_scale_rating(AVG(mr.portion)) AS portion_score,
    CASE
      WHEN COUNT(mr.would_order_again) = 0 THEN NULL
      ELSE (100.0 * COUNT(*) FILTER (WHERE mr.would_order_again IS TRUE)
        / COUNT(mr.would_order_again))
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
        FROM public.meal_ratings taste_row
        WHERE taste_row.restaurant_key = g.restaurant_key
          AND taste_row.city_key = g.city_key
          AND taste_row.item_key = g.item_key
          AND taste_row.taste IS NOT NULL
          AND NOT public.is_user_hidden(taste_row.user_id)
      )
    ) AS consistency_score,
    GREATEST(g.item_count, COUNT(mr.id)::integer) AS sample_count
  FROM bitter_item_groups g
  LEFT JOIN public.meal_ratings mr
    ON mr.restaurant_key = g.restaurant_key
   AND mr.city_key = g.city_key
   AND mr.item_key = g.item_key
   AND NOT public.is_user_hidden(mr.user_id)
  GROUP BY
    g.restaurant_key,
    g.city_key,
    g.item_key,
    g.restaurant_name,
    g.city,
    g.item_count,
    g.avg_value,
    g.value_samples;

  CREATE TEMP TABLE bitter_restaurant_combined ON COMMIT DROP AS
  SELECT
    raw.*,
    public.bitter_combine(
      raw.value_score,
      raw.taste_score,
      raw.quality_score,
      raw.portion_score,
      raw.would_order_again_score,
      raw.consistency_score
    ) AS raw_score
  FROM bitter_restaurant_raw raw;

  CREATE TEMP TABLE bitter_item_combined ON COMMIT DROP AS
  SELECT
    raw.*,
    public.bitter_combine(
      raw.value_score,
      raw.taste_score,
      raw.quality_score,
      raw.portion_score,
      raw.would_order_again_score,
      raw.consistency_score
    ) AS raw_score
  FROM bitter_item_raw raw;

  DELETE FROM public.restaurant_bitter_scores
  WHERE NOT scoped OR city_key = ANY (cities);
  INSERT INTO public.restaurant_bitter_scores (
    restaurant_key,
    city_key,
    restaurant_name,
    city,
    score,
    raw_score,
    band,
    confidence,
    sample_count,
    value_score,
    taste_score,
    quality_score,
    portion_score,
    would_order_again_score,
    consistency_score,
    prior_mean,
    prior_weight,
    updated_at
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
    restaurant_key,
    city_key,
    item_key,
    restaurant_name,
    city,
    score,
    raw_score,
    band,
    confidence,
    sample_count,
    value_score,
    taste_score,
    quality_score,
    portion_score,
    would_order_again_score,
    consistency_score,
    prior_mean,
    prior_weight,
    updated_at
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

  -- Sparse cities shrink toward the global mean, so refresh their stored
  -- scores when a scoped refresh changed rows elsewhere.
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
$$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.bitter_refresh_cities(p_city_keys text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_city_keys IS NULL OR COALESCE(array_length(p_city_keys, 1), 0) = 0 THEN
    RETURN;
  END IF;
  PERFORM public.refresh_bitter_scores(p_city_keys);
END;
$$;

REVOKE ALL ON FUNCTION public.bitter_refresh_cities(text[]) FROM PUBLIC, anon, authenticated;

-- Statement-level triggers refresh each affected city once per statement.
CREATE OR REPLACE FUNCTION public.sync_bitter_scores_receipts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cities text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT array_agg(DISTINCT COALESCE(city_key, '')) INTO cities FROM new_rows;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT array_agg(DISTINCT COALESCE(city_key, '')) INTO cities FROM old_rows;
  ELSE
    SELECT array_agg(DISTINCT city_key) INTO cities
    FROM (
      SELECT COALESCE(city_key, '') AS city_key FROM new_rows
      UNION
      SELECT COALESCE(city_key, '') AS city_key FROM old_rows
    ) changed;
  END IF;
  PERFORM public.bitter_refresh_cities(cities);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_scores_receipts() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_bitter_scores_items()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cities text[];
  receipt_ids uuid[];
  missing integer := 0;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT array_agg(DISTINCT receipt_id) INTO receipt_ids FROM new_rows;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT array_agg(DISTINCT receipt_id) INTO receipt_ids FROM old_rows;
  ELSE
    SELECT array_agg(DISTINCT receipt_id) INTO receipt_ids
    FROM (
      SELECT receipt_id FROM new_rows
      UNION
      SELECT receipt_id FROM old_rows
    ) changed;
  END IF;

  IF receipt_ids IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT array_agg(DISTINCT COALESCE(r.city_key, ''))
    INTO cities
  FROM public.receipts r
  WHERE r.id = ANY (receipt_ids);

  -- A cascaded delete can remove the parent receipt before this runs.
  -- The receipt delete trigger refreshes that city, but fall back to a
  -- full rebuild if any parent is already gone and no city was found.
  SELECT COUNT(*) INTO missing
  FROM unnest(receipt_ids) AS rid
  WHERE NOT EXISTS (SELECT 1 FROM public.receipts r WHERE r.id = rid);

  IF missing > 0 THEN
    PERFORM public.refresh_bitter_scores();
  ELSE
    PERFORM public.bitter_refresh_cities(cities);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_scores_items() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_bitter_scores_ratings()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cities text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT array_agg(DISTINCT COALESCE(city_key, '')) INTO cities FROM new_rows;
  ELSIF TG_OP = 'DELETE' THEN
    SELECT array_agg(DISTINCT COALESCE(city_key, '')) INTO cities FROM old_rows;
  ELSE
    SELECT array_agg(DISTINCT city_key) INTO cities
    FROM (
      SELECT COALESCE(city_key, '') AS city_key FROM new_rows
      UNION
      SELECT COALESCE(city_key, '') AS city_key FROM old_rows
    ) changed;
  END IF;
  PERFORM public.bitter_refresh_cities(cities);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_scores_ratings() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_bitter_scores()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.refresh_bitter_scores();
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_scores() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS refresh_bitter_scores_receipt ON public.receipts;
DROP TRIGGER IF EXISTS refresh_bitter_scores_receipt_insert ON public.receipts;
DROP TRIGGER IF EXISTS refresh_bitter_scores_receipt_update ON public.receipts;
DROP TRIGGER IF EXISTS refresh_bitter_scores_receipt_delete ON public.receipts;

CREATE TRIGGER refresh_bitter_scores_receipt_insert
  AFTER INSERT ON public.receipts
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_receipts();

CREATE TRIGGER refresh_bitter_scores_receipt_update
  AFTER UPDATE ON public.receipts
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_receipts();

CREATE TRIGGER refresh_bitter_scores_receipt_delete
  AFTER DELETE ON public.receipts
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_receipts();

DROP TRIGGER IF EXISTS refresh_bitter_scores_item ON public.line_items;
DROP TRIGGER IF EXISTS refresh_bitter_scores_item_insert ON public.line_items;
DROP TRIGGER IF EXISTS refresh_bitter_scores_item_update ON public.line_items;
DROP TRIGGER IF EXISTS refresh_bitter_scores_item_delete ON public.line_items;

CREATE TRIGGER refresh_bitter_scores_item_insert
  AFTER INSERT ON public.line_items
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_items();

CREATE TRIGGER refresh_bitter_scores_item_update
  AFTER UPDATE ON public.line_items
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_items();

CREATE TRIGGER refresh_bitter_scores_item_delete
  AFTER DELETE ON public.line_items
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_items();

DROP TRIGGER IF EXISTS refresh_bitter_scores_rating ON public.meal_ratings;
DROP TRIGGER IF EXISTS refresh_bitter_scores_rating_insert ON public.meal_ratings;
DROP TRIGGER IF EXISTS refresh_bitter_scores_rating_update ON public.meal_ratings;
DROP TRIGGER IF EXISTS refresh_bitter_scores_rating_delete ON public.meal_ratings;

CREATE TRIGGER refresh_bitter_scores_rating_insert
  AFTER INSERT ON public.meal_ratings
  REFERENCING NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_ratings();

CREATE TRIGGER refresh_bitter_scores_rating_update
  AFTER UPDATE ON public.meal_ratings
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_ratings();

CREATE TRIGGER refresh_bitter_scores_rating_delete
  AFTER DELETE ON public.meal_ratings
  REFERENCING OLD TABLE AS old_rows
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.sync_bitter_scores_ratings();

DROP TRIGGER IF EXISTS refresh_bitter_scores_hidden_user ON public.users;
CREATE TRIGGER refresh_bitter_scores_hidden_user
  AFTER UPDATE OF hidden_at ON public.users
  FOR EACH ROW
  WHEN (OLD.hidden_at IS DISTINCT FROM NEW.hidden_at)
  EXECUTE FUNCTION public.sync_bitter_scores();

SELECT public.refresh_bitter_scores();
