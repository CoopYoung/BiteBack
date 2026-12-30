/*
  Scale Bitter Scale refresh.

  A full rebuild at tens of thousands of receipts spent almost all of
  its time in refresh_bitter_scores_compute: nested bitter_percentile
  calls rebuilt city peer arrays once per sample, and is_user_hidden /
  bitter_account_factor ran per receipt. This migration:

  - Rewrites compute as set-based SQL with the same weights, caps,
    hidden-author exclusions, Bayesian shrinkage, and rounding.
  - Upserts score rows instead of deleting a whole city first, so
    readers keep the previous snapshot until commit.
  - Records dirty cities from receipt, line-item, rating, and
    hidden-author writes. Incremental refresh rebuilds only those
    cities. A full rebuild stays available for recovery.
  - Keeps saved-item alert generation inside refresh_bitter_scores.
*/

CREATE TABLE IF NOT EXISTS public.bitter_score_dirty_cities (
  city_key TEXT PRIMARY KEY,
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT bitter_score_dirty_cities_key_len CHECK (char_length(city_key) <= 80)
);

ALTER TABLE public.bitter_score_dirty_cities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bitter_score_dirty_cities FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bitter_score_dirty_cities TO service_role;

CREATE INDEX IF NOT EXISTS receipts_user_scored_idx
  ON public.receipts (user_id)
  WHERE total > 0;

CREATE INDEX IF NOT EXISTS meal_ratings_city_visible_idx
  ON public.meal_ratings (city_key, restaurant_key)
  WHERE NOT score_excluded;

CREATE TABLE IF NOT EXISTS public.bitter_score_refresh_restaurant_stage (
  restaurant_key text,
  city_key text,
  restaurant_name text,
  city text,
  score numeric,
  raw_score numeric,
  band text,
  confidence text,
  sample_count integer,
  value_score numeric,
  taste_score numeric,
  quality_score numeric,
  portion_score numeric,
  would_order_again_score numeric,
  consistency_score numeric,
  prior_mean numeric,
  prior_weight numeric
);

CREATE TABLE IF NOT EXISTS public.bitter_score_refresh_item_stage (
  restaurant_key text,
  city_key text,
  item_key text,
  restaurant_name text,
  city text,
  score numeric,
  raw_score numeric,
  band text,
  confidence text,
  sample_count integer,
  value_score numeric,
  taste_score numeric,
  quality_score numeric,
  portion_score numeric,
  would_order_again_score numeric,
  consistency_score numeric,
  prior_mean numeric,
  prior_weight numeric
);

ALTER TABLE public.bitter_score_refresh_restaurant_stage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bitter_score_refresh_item_stage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bitter_score_refresh_restaurant_stage FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.bitter_score_refresh_item_stage FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.bitter_score_refresh_restaurant_stage TO service_role;
GRANT ALL ON TABLE public.bitter_score_refresh_item_stage TO service_role;

CREATE OR REPLACE FUNCTION public.bitter_percentile_rank(
  p_value numeric,
  p_n integer,
  p_below integer,
  p_equal integer
)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN p_value IS NULL OR COALESCE(p_n, 0) = 0 THEN NULL
    WHEN p_n = 1 THEN 50
    ELSE (100.0 * (COALESCE(p_below, 0) + 0.5 * GREATEST(COALESCE(p_equal, 0) - 1, 0))) / (p_n - 1)
  END;
$$;

REVOKE ALL ON FUNCTION public.bitter_percentile_rank(numeric, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bitter_percentile_rank(numeric, integer, integer, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.sync_bitter_score_dirty(p_city_keys text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_city_keys IS NULL OR COALESCE(array_length(p_city_keys, 1), 0) = 0 THEN
    RETURN;
  END IF;

  INSERT INTO public.bitter_score_dirty_cities (city_key, marked_at)
  SELECT DISTINCT COALESCE(c, ''), now()
  FROM unnest(p_city_keys) AS c
  ON CONFLICT (city_key) DO UPDATE
    SET marked_at = EXCLUDED.marked_at;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_score_dirty(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_bitter_score_dirty(text[]) TO service_role;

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

  TRUNCATE public.bitter_score_refresh_restaurant_stage;
  TRUNCATE public.bitter_score_refresh_item_stage;

  INSERT INTO public.bitter_score_refresh_restaurant_stage
  WITH user_score_meta AS MATERIALIZED (
    SELECT
      u.id,
      u.hidden_at IS NOT NULL AS hidden,
      CASE
        WHEN u.created_at > now() - interval '24 hours' THEN 0.4
        WHEN COALESCE(sc.cnt, 0) < 2 THEN 0.4
        ELSE 1.0
      END AS account_factor
    FROM public.users u
    LEFT JOIN (
      SELECT r.user_id, COUNT(*)::integer AS cnt
      FROM public.receipts r
      WHERE r.total > 0
      GROUP BY r.user_id
    ) sc ON sc.user_id = u.id
  ),
  bitter_receipts AS MATERIALIZED (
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
        (CASE WHEN r.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY r.user_id, COALESCE(r.restaurant_key, ''), COALESCE(r.city_key, '')
          ORDER BY
            (CASE WHEN r.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) DESC,
            r.created_at DESC,
            r.id
        ) AS user_rank
      FROM public.receipts r
      LEFT JOIN user_score_meta m ON m.id = r.user_id
      WHERE r.total > 0
        AND NOT COALESCE(m.hidden, false)
        AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= receipt_cap
  ),
  bitter_ratings AS MATERIALIZED (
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
        (CASE WHEN rec.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id, mr.restaurant_key, mr.city_key
          ORDER BY
            (CASE WHEN rec.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) DESC,
            mr.created_at DESC,
            mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      JOIN public.receipts rec ON rec.id = mr.receipt_id
      LEFT JOIN user_score_meta m ON m.id = mr.user_id
      WHERE mr.item_key IS NULL
        AND NOT mr.score_excluded
        AND NOT COALESCE(m.hidden, false)
        AND (NOT scoped OR COALESCE(mr.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= rating_cap
  ),
  restaurant_names AS MATERIALIZED (
    SELECT restaurant_key, city_key, restaurant_name
    FROM (
      SELECT
        restaurant_key,
        city_key,
        restaurant_name,
        ROW_NUMBER() OVER (
          PARTITION BY restaurant_key, city_key
          ORDER BY COUNT(*) DESC, restaurant_name
        ) AS rn
      FROM bitter_receipts
      GROUP BY restaurant_key, city_key, restaurant_name
    ) ranked
    WHERE rn = 1
  ),
  city_names AS MATERIALIZED (
    SELECT restaurant_key, city_key, city
    FROM (
      SELECT
        restaurant_key,
        city_key,
        city,
        ROW_NUMBER() OVER (
          PARTITION BY restaurant_key, city_key
          ORDER BY COUNT(*) DESC, city
        ) AS rn
      FROM bitter_receipts
      GROUP BY restaurant_key, city_key, city
    ) ranked
    WHERE rn = 1
  ),
  bitter_restaurant_groups AS MATERIALIZED (
    SELECT
      b.restaurant_key,
      b.city_key,
      SUM(b.calories_per_dollar * b.weight) / NULLIF(SUM(b.weight), 0) AS avg_value,
      COUNT(*)::integer AS receipt_count,
      ARRAY_AGG(b.calories_per_dollar) AS value_samples
    FROM bitter_receipts b
    WHERE b.calories_per_dollar IS NOT NULL
    GROUP BY b.restaurant_key, b.city_key
  ),
  restaurant_peer_stats AS MATERIALIZED (
    SELECT
      city_key,
      avg_value,
      COUNT(*)::integer AS equal_count,
      SUM(COUNT(*)) OVER (PARTITION BY city_key)::integer AS n,
      (
        SUM(COUNT(*)) OVER (
          PARTITION BY city_key
          ORDER BY avg_value
          RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) - COUNT(*)
      )::integer AS below
    FROM bitter_restaurant_groups
    GROUP BY city_key, avg_value
  ),
  city_receipt_value_stats AS MATERIALIZED (
    SELECT
      city_key,
      calories_per_dollar AS value,
      COUNT(*)::integer AS equal_count,
      SUM(COUNT(*)) OVER (PARTITION BY city_key)::integer AS n,
      (
        SUM(COUNT(*)) OVER (
          PARTITION BY city_key
          ORDER BY calories_per_dollar
          RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) - COUNT(*)
      )::integer AS below
    FROM bitter_receipts
    WHERE calories_per_dollar IS NOT NULL
    GROUP BY city_key, calories_per_dollar
  ),
  restaurant_value_percentiles AS MATERIALIZED (
    SELECT
      g.restaurant_key,
      g.city_key,
      ARRAY_AGG(
        public.bitter_percentile_rank(sample, s.n, s.below, s.equal_count)
      ) AS value_percentiles
    FROM bitter_restaurant_groups g
    CROSS JOIN LATERAL unnest(g.value_samples) AS sample
    JOIN city_receipt_value_stats s
      ON s.city_key = g.city_key
     AND s.value = sample
    GROUP BY g.restaurant_key, g.city_key
  ),
  restaurant_taste_samples AS MATERIALIZED (
    SELECT
      restaurant_key,
      city_key,
      ARRAY_AGG(public.bitter_scale_rating(taste)) FILTER (WHERE taste IS NOT NULL) AS taste_samples
    FROM bitter_ratings
    GROUP BY restaurant_key, city_key
  ),
  bitter_restaurant_raw AS MATERIALIZED (
    SELECT
      g.restaurant_key,
      g.city_key,
      rn.restaurant_name,
      cn.city,
      g.receipt_count,
      public.bitter_percentile_rank(g.avg_value, ps.n, ps.below, ps.equal_count) AS value_score,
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
        COALESCE(vp.value_percentiles, ARRAY[]::numeric[])
        || COALESCE(ts.taste_samples, ARRAY[]::numeric[])
      ) AS consistency_score,
      GREATEST(g.receipt_count, COUNT(mr.id)::integer) AS sample_count
    FROM bitter_restaurant_groups g
    JOIN restaurant_peer_stats ps
      ON ps.city_key = g.city_key
     AND ps.avg_value = g.avg_value
    LEFT JOIN restaurant_names rn
      ON rn.restaurant_key = g.restaurant_key
     AND rn.city_key = g.city_key
    LEFT JOIN city_names cn
      ON cn.restaurant_key = g.restaurant_key
     AND cn.city_key = g.city_key
    LEFT JOIN restaurant_value_percentiles vp
      ON vp.restaurant_key = g.restaurant_key
     AND vp.city_key = g.city_key
    LEFT JOIN restaurant_taste_samples ts
      ON ts.restaurant_key = g.restaurant_key
     AND ts.city_key = g.city_key
    LEFT JOIN bitter_ratings mr
      ON mr.restaurant_key = g.restaurant_key
     AND mr.city_key = g.city_key
    GROUP BY
      g.restaurant_key, g.city_key, rn.restaurant_name, cn.city,
      g.receipt_count, g.avg_value, ps.n, ps.below, ps.equal_count,
      vp.value_percentiles, ts.taste_samples
  ),
  bitter_restaurant_combined AS MATERIALIZED (
    SELECT
      raw.*,
      public.bitter_combine(
        raw.value_score, raw.taste_score, raw.quality_score,
        raw.portion_score, raw.would_order_again_score, raw.consistency_score
      ) AS raw_score
    FROM bitter_restaurant_raw raw
  ),
  city_prior AS MATERIALIZED (
    SELECT city_key, COUNT(*) FILTER (WHERE raw_score IS NOT NULL) AS scored, AVG(raw_score) AS city_mean
    FROM bitter_restaurant_combined
    GROUP BY city_key
  ),
  global_prior AS MATERIALIZED (
    SELECT SUM(raw_score) / NULLIF(COUNT(raw_score), 0) AS global_mean
    FROM (
      SELECT raw_score FROM bitter_restaurant_combined WHERE raw_score IS NOT NULL
      UNION ALL
      SELECT stored.raw_score
      FROM public.restaurant_bitter_scores stored
      WHERE scoped AND NOT (stored.city_key = ANY (cities))
    ) global_row
  )
  SELECT
    c.restaurant_key,
    c.city_key,
    COALESCE(c.restaurant_name, ''),
    COALESCE(c.city, ''),
    ROUND(public.bitter_shrink(
      c.raw_score,
      c.sample_count,
      CASE WHEN cp.scored >= sparse_min THEN cp.city_mean ELSE gp.global_mean END
    )::numeric, 1),
    c.raw_score,
    public.bitter_band(ROUND(public.bitter_shrink(
      c.raw_score,
      c.sample_count,
      CASE WHEN cp.scored >= sparse_min THEN cp.city_mean ELSE gp.global_mean END
    )::numeric, 1)),
    public.bitter_confidence(c.sample_count),
    c.sample_count,
    CASE WHEN c.value_score IS NULL THEN NULL ELSE ROUND(c.value_score::numeric, 1) END,
    CASE WHEN c.taste_score IS NULL THEN NULL ELSE ROUND(c.taste_score::numeric, 1) END,
    CASE WHEN c.quality_score IS NULL THEN NULL ELSE ROUND(c.quality_score::numeric, 1) END,
    CASE WHEN c.portion_score IS NULL THEN NULL ELSE ROUND(c.portion_score::numeric, 1) END,
    CASE WHEN c.would_order_again_score IS NULL THEN NULL ELSE ROUND(c.would_order_again_score::numeric, 1) END,
    CASE WHEN c.consistency_score IS NULL THEN NULL ELSE ROUND(c.consistency_score::numeric, 1) END,
    CASE WHEN cp.scored >= sparse_min THEN cp.city_mean ELSE gp.global_mean END,
    public.bitter_prior_weight()
  FROM bitter_restaurant_combined c
  JOIN city_prior cp ON cp.city_key = c.city_key
  CROSS JOIN global_prior gp
  WHERE c.raw_score IS NOT NULL;

  INSERT INTO public.restaurant_bitter_scores (
    restaurant_key, city_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, updated_at
  )
  SELECT
    restaurant_key, city_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, now()
  FROM public.bitter_score_refresh_restaurant_stage
  ON CONFLICT (restaurant_key, city_key) DO UPDATE SET
    restaurant_name = EXCLUDED.restaurant_name,
    city = EXCLUDED.city,
    score = EXCLUDED.score,
    raw_score = EXCLUDED.raw_score,
    band = EXCLUDED.band,
    confidence = EXCLUDED.confidence,
    sample_count = EXCLUDED.sample_count,
    value_score = EXCLUDED.value_score,
    taste_score = EXCLUDED.taste_score,
    quality_score = EXCLUDED.quality_score,
    portion_score = EXCLUDED.portion_score,
    would_order_again_score = EXCLUDED.would_order_again_score,
    consistency_score = EXCLUDED.consistency_score,
    prior_mean = EXCLUDED.prior_mean,
    prior_weight = EXCLUDED.prior_weight,
    updated_at = now()
  WHERE (
    restaurant_bitter_scores.restaurant_name, restaurant_bitter_scores.city,
    restaurant_bitter_scores.score, restaurant_bitter_scores.raw_score,
    restaurant_bitter_scores.band, restaurant_bitter_scores.confidence,
    restaurant_bitter_scores.sample_count, restaurant_bitter_scores.value_score,
    restaurant_bitter_scores.taste_score, restaurant_bitter_scores.quality_score,
    restaurant_bitter_scores.portion_score, restaurant_bitter_scores.would_order_again_score,
    restaurant_bitter_scores.consistency_score, restaurant_bitter_scores.prior_mean,
    restaurant_bitter_scores.prior_weight
  ) IS DISTINCT FROM (
    EXCLUDED.restaurant_name, EXCLUDED.city, EXCLUDED.score, EXCLUDED.raw_score,
    EXCLUDED.band, EXCLUDED.confidence, EXCLUDED.sample_count, EXCLUDED.value_score,
    EXCLUDED.taste_score, EXCLUDED.quality_score, EXCLUDED.portion_score,
    EXCLUDED.would_order_again_score, EXCLUDED.consistency_score, EXCLUDED.prior_mean,
    EXCLUDED.prior_weight
  );

  DELETE FROM public.restaurant_bitter_scores s
  WHERE (NOT scoped OR s.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1 FROM public.bitter_score_refresh_restaurant_stage n
      WHERE n.restaurant_key = s.restaurant_key
        AND n.city_key = s.city_key
    );

  INSERT INTO public.bitter_score_refresh_item_stage
  WITH user_score_meta AS MATERIALIZED (
    SELECT
      u.id,
      u.hidden_at IS NOT NULL AS hidden,
      CASE
        WHEN u.created_at > now() - interval '24 hours' THEN 0.4
        WHEN COALESCE(sc.cnt, 0) < 2 THEN 0.4
        ELSE 1.0
      END AS account_factor
    FROM public.users u
    LEFT JOIN (
      SELECT r.user_id, COUNT(*)::integer AS cnt
      FROM public.receipts r
      WHERE r.total > 0
      GROUP BY r.user_id
    ) sc ON sc.user_id = u.id
  ),
  bitter_receipts AS MATERIALIZED (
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
        (CASE WHEN r.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY r.user_id, COALESCE(r.restaurant_key, ''), COALESCE(r.city_key, '')
          ORDER BY
            (CASE WHEN r.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) DESC,
            r.created_at DESC,
            r.id
        ) AS user_rank
      FROM public.receipts r
      LEFT JOIN user_score_meta m ON m.id = r.user_id
      WHERE r.total > 0
        AND NOT COALESCE(m.hidden, false)
        AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= receipt_cap
  ),
  bitter_item_ratings AS MATERIALIZED (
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
        (CASE WHEN rec.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) AS weight,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id, mr.restaurant_key, mr.city_key, mr.item_key
          ORDER BY
            (CASE WHEN rec.score_backed THEN 1.0 ELSE 0.5 END) * COALESCE(m.account_factor, 0.4) DESC,
            mr.created_at DESC,
            mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      JOIN public.receipts rec ON rec.id = mr.receipt_id
      LEFT JOIN user_score_meta m ON m.id = mr.user_id
      WHERE mr.item_key IS NOT NULL
        AND NOT mr.score_excluded
        AND NOT COALESCE(m.hidden, false)
        AND (NOT scoped OR COALESCE(mr.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= rating_cap
  ),
  restaurant_names AS MATERIALIZED (
    SELECT restaurant_key, city_key, restaurant_name
    FROM (
      SELECT
        restaurant_key,
        city_key,
        restaurant_name,
        ROW_NUMBER() OVER (
          PARTITION BY restaurant_key, city_key
          ORDER BY COUNT(*) DESC, restaurant_name
        ) AS rn
      FROM bitter_receipts
      GROUP BY restaurant_key, city_key, restaurant_name
    ) ranked
    WHERE rn = 1
  ),
  city_names AS MATERIALIZED (
    SELECT restaurant_key, city_key, city
    FROM (
      SELECT
        restaurant_key,
        city_key,
        city,
        ROW_NUMBER() OVER (
          PARTITION BY restaurant_key, city_key
          ORDER BY COUNT(*) DESC, city
        ) AS rn
      FROM bitter_receipts
      GROUP BY restaurant_key, city_key, city
    ) ranked
    WHERE rn = 1
  ),
  bitter_item_lines AS MATERIALIZED (
    SELECT
      br.restaurant_key,
      br.city_key,
      public.item_key(li.item_name) AS item_key,
      li.calories / li.price AS value_sample,
      br.weight
    FROM public.line_items li
    JOIN bitter_receipts br ON br.id = li.receipt_id
    WHERE li.price IS NOT NULL
      AND li.price > 0
      AND li.calories IS NOT NULL
      AND li.calories >= 0
      AND public.item_key(li.item_name) <> ''
  ),
  bitter_item_groups AS MATERIALIZED (
    SELECT
      restaurant_key,
      city_key,
      item_key,
      SUM(value_sample * weight) / NULLIF(SUM(weight), 0) AS avg_value,
      COUNT(*)::integer AS item_count,
      ARRAY_AGG(value_sample) AS value_samples
    FROM bitter_item_lines
    GROUP BY restaurant_key, city_key, item_key
  ),
  item_peer_stats AS MATERIALIZED (
    SELECT
      city_key,
      avg_value,
      COUNT(*)::integer AS equal_count,
      SUM(COUNT(*)) OVER (PARTITION BY city_key)::integer AS n,
      (
        SUM(COUNT(*)) OVER (
          PARTITION BY city_key
          ORDER BY avg_value
          RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) - COUNT(*)
      )::integer AS below
    FROM bitter_item_groups
    GROUP BY city_key, avg_value
  ),
  city_item_value_stats AS MATERIALIZED (
    SELECT
      city_key,
      value_sample AS value,
      COUNT(*)::integer AS equal_count,
      SUM(COUNT(*)) OVER (PARTITION BY city_key)::integer AS n,
      (
        SUM(COUNT(*)) OVER (
          PARTITION BY city_key
          ORDER BY value_sample
          RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) - COUNT(*)
      )::integer AS below
    FROM bitter_item_lines
    GROUP BY city_key, value_sample
  ),
  item_value_percentiles AS MATERIALIZED (
    SELECT
      g.restaurant_key,
      g.city_key,
      g.item_key,
      ARRAY_AGG(
        public.bitter_percentile_rank(sample, s.n, s.below, s.equal_count)
      ) AS value_percentiles
    FROM bitter_item_groups g
    CROSS JOIN LATERAL unnest(g.value_samples) AS sample
    JOIN city_item_value_stats s
      ON s.city_key = g.city_key
     AND s.value = sample
    GROUP BY g.restaurant_key, g.city_key, g.item_key
  ),
  item_taste_samples AS MATERIALIZED (
    SELECT
      restaurant_key,
      city_key,
      item_key,
      ARRAY_AGG(public.bitter_scale_rating(taste)) FILTER (WHERE taste IS NOT NULL) AS taste_samples
    FROM bitter_item_ratings
    GROUP BY restaurant_key, city_key, item_key
  ),
  bitter_item_raw AS MATERIALIZED (
    SELECT
      g.restaurant_key,
      g.city_key,
      g.item_key,
      rn.restaurant_name,
      cn.city,
      g.item_count,
      public.bitter_percentile_rank(g.avg_value, ps.n, ps.below, ps.equal_count) AS value_score,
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
        COALESCE(vp.value_percentiles, ARRAY[]::numeric[])
        || COALESCE(ts.taste_samples, ARRAY[]::numeric[])
      ) AS consistency_score,
      GREATEST(g.item_count, COUNT(mr.id)::integer) AS sample_count
    FROM bitter_item_groups g
    JOIN item_peer_stats ps
      ON ps.city_key = g.city_key
     AND ps.avg_value = g.avg_value
    LEFT JOIN restaurant_names rn
      ON rn.restaurant_key = g.restaurant_key
     AND rn.city_key = g.city_key
    LEFT JOIN city_names cn
      ON cn.restaurant_key = g.restaurant_key
     AND cn.city_key = g.city_key
    LEFT JOIN item_value_percentiles vp
      ON vp.restaurant_key = g.restaurant_key
     AND vp.city_key = g.city_key
     AND vp.item_key = g.item_key
    LEFT JOIN item_taste_samples ts
      ON ts.restaurant_key = g.restaurant_key
     AND ts.city_key = g.city_key
     AND ts.item_key = g.item_key
    LEFT JOIN bitter_item_ratings mr
      ON mr.restaurant_key = g.restaurant_key
     AND mr.city_key = g.city_key
     AND mr.item_key = g.item_key
    GROUP BY
      g.restaurant_key, g.city_key, g.item_key, rn.restaurant_name, cn.city,
      g.item_count, g.avg_value, ps.n, ps.below, ps.equal_count,
      vp.value_percentiles, ts.taste_samples
  ),
  bitter_item_combined AS MATERIALIZED (
    SELECT
      raw.*,
      public.bitter_combine(
        raw.value_score, raw.taste_score, raw.quality_score,
        raw.portion_score, raw.would_order_again_score, raw.consistency_score
      ) AS raw_score
    FROM bitter_item_raw raw
  ),
  city_prior AS MATERIALIZED (
    SELECT city_key, COUNT(*) FILTER (WHERE raw_score IS NOT NULL) AS scored, AVG(raw_score) AS city_mean
    FROM bitter_item_combined
    GROUP BY city_key
  ),
  global_prior AS MATERIALIZED (
    SELECT SUM(raw_score) / NULLIF(COUNT(raw_score), 0) AS global_mean
    FROM (
      SELECT raw_score FROM bitter_item_combined WHERE raw_score IS NOT NULL
      UNION ALL
      SELECT stored.raw_score
      FROM public.item_bitter_scores stored
      WHERE scoped AND NOT (stored.city_key = ANY (cities))
    ) global_row
  )
  SELECT
    c.restaurant_key,
    c.city_key,
    c.item_key,
    COALESCE(c.restaurant_name, ''),
    COALESCE(c.city, ''),
    ROUND(public.bitter_shrink(
      c.raw_score,
      c.sample_count,
      CASE WHEN cp.scored >= sparse_min THEN cp.city_mean ELSE gp.global_mean END
    )::numeric, 1),
    c.raw_score,
    public.bitter_band(ROUND(public.bitter_shrink(
      c.raw_score,
      c.sample_count,
      CASE WHEN cp.scored >= sparse_min THEN cp.city_mean ELSE gp.global_mean END
    )::numeric, 1)),
    public.bitter_confidence(c.sample_count),
    c.sample_count,
    CASE WHEN c.value_score IS NULL THEN NULL ELSE ROUND(c.value_score::numeric, 1) END,
    CASE WHEN c.taste_score IS NULL THEN NULL ELSE ROUND(c.taste_score::numeric, 1) END,
    CASE WHEN c.quality_score IS NULL THEN NULL ELSE ROUND(c.quality_score::numeric, 1) END,
    CASE WHEN c.portion_score IS NULL THEN NULL ELSE ROUND(c.portion_score::numeric, 1) END,
    CASE WHEN c.would_order_again_score IS NULL THEN NULL ELSE ROUND(c.would_order_again_score::numeric, 1) END,
    CASE WHEN c.consistency_score IS NULL THEN NULL ELSE ROUND(c.consistency_score::numeric, 1) END,
    CASE WHEN cp.scored >= sparse_min THEN cp.city_mean ELSE gp.global_mean END,
    public.bitter_prior_weight()
  FROM bitter_item_combined c
  JOIN city_prior cp ON cp.city_key = c.city_key
  CROSS JOIN global_prior gp
  WHERE c.raw_score IS NOT NULL;

  INSERT INTO public.item_bitter_scores (
    restaurant_key, city_key, item_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, updated_at
  )
  SELECT
    restaurant_key, city_key, item_key, restaurant_name, city, score, raw_score, band, confidence,
    sample_count, value_score, taste_score, quality_score, portion_score,
    would_order_again_score, consistency_score, prior_mean, prior_weight, now()
  FROM public.bitter_score_refresh_item_stage
  ON CONFLICT (restaurant_key, city_key, item_key) DO UPDATE SET
    restaurant_name = EXCLUDED.restaurant_name,
    city = EXCLUDED.city,
    score = EXCLUDED.score,
    raw_score = EXCLUDED.raw_score,
    band = EXCLUDED.band,
    confidence = EXCLUDED.confidence,
    sample_count = EXCLUDED.sample_count,
    value_score = EXCLUDED.value_score,
    taste_score = EXCLUDED.taste_score,
    quality_score = EXCLUDED.quality_score,
    portion_score = EXCLUDED.portion_score,
    would_order_again_score = EXCLUDED.would_order_again_score,
    consistency_score = EXCLUDED.consistency_score,
    prior_mean = EXCLUDED.prior_mean,
    prior_weight = EXCLUDED.prior_weight,
    updated_at = now()
  WHERE (
    item_bitter_scores.restaurant_name, item_bitter_scores.city,
    item_bitter_scores.score, item_bitter_scores.raw_score,
    item_bitter_scores.band, item_bitter_scores.confidence,
    item_bitter_scores.sample_count, item_bitter_scores.value_score,
    item_bitter_scores.taste_score, item_bitter_scores.quality_score,
    item_bitter_scores.portion_score, item_bitter_scores.would_order_again_score,
    item_bitter_scores.consistency_score, item_bitter_scores.prior_mean,
    item_bitter_scores.prior_weight
  ) IS DISTINCT FROM (
    EXCLUDED.restaurant_name, EXCLUDED.city, EXCLUDED.score, EXCLUDED.raw_score,
    EXCLUDED.band, EXCLUDED.confidence, EXCLUDED.sample_count, EXCLUDED.value_score,
    EXCLUDED.taste_score, EXCLUDED.quality_score, EXCLUDED.portion_score,
    EXCLUDED.would_order_again_score, EXCLUDED.consistency_score, EXCLUDED.prior_mean,
    EXCLUDED.prior_weight
  );

  DELETE FROM public.item_bitter_scores s
  WHERE (NOT scoped OR s.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1 FROM public.bitter_score_refresh_item_stage n
      WHERE n.restaurant_key = s.restaurant_key
        AND n.city_key = s.city_key
        AND n.item_key = s.item_key
    );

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

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cities text[];
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(872314, 1);

  IF p_city_keys IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
  END IF;

  PERFORM public.refresh_bitter_scores_compute(p_city_keys);
  PERFORM public.snapshot_bitter_score_weeks(p_city_keys);

  DELETE FROM public.item_bitter_score_weeks w
  WHERE (p_city_keys IS NULL OR w.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1 FROM public.item_bitter_scores s
      WHERE s.restaurant_key = w.restaurant_key
        AND s.city_key = w.city_key
        AND s.item_key = w.item_key
    );
  PERFORM public.refresh_city_dish_scores(p_city_keys);
  PERFORM public.generate_saved_item_alerts(p_city_keys);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores_full()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  started timestamptz := clock_timestamp();
BEGIN
  PERFORM public.refresh_bitter_scores(NULL);
  DELETE FROM public.bitter_score_dirty_cities
  WHERE marked_at <= started;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores_full() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores_full() TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_bitter_scores_incremental()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  started timestamptz := clock_timestamp();
  cities text[];
  aging text[];
BEGIN
  IF NOT pg_catalog.pg_try_advisory_xact_lock(872314, 1) THEN
    RETURN 0;
  END IF;

  -- Accounts younger than 24 hours weigh 0.4. Catch cities whose diners
  -- crossed that line since the last refresh.
  SELECT COALESCE(array_agg(DISTINCT COALESCE(r.city_key, '')), ARRAY[]::text[])
    INTO aging
  FROM public.receipts r
  JOIN public.users u ON u.id = r.user_id
  WHERE r.total > 0
    AND u.created_at > now() - interval '25 hours'
    AND u.created_at <= now() - interval '24 hours';

  IF COALESCE(array_length(aging, 1), 0) > 0 THEN
    PERFORM public.sync_bitter_score_dirty(aging);
  END IF;

  SELECT COALESCE(array_agg(d.city_key ORDER BY d.city_key), ARRAY[]::text[])
    INTO cities
  FROM public.bitter_score_dirty_cities d
  WHERE d.marked_at <= started;

  IF COALESCE(array_length(cities, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  PERFORM public.refresh_bitter_scores(cities);

  DELETE FROM public.bitter_score_dirty_cities d
  WHERE d.city_key = ANY (cities)
    AND d.marked_at <= started;

  RETURN COALESCE(array_length(cities, 1), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_bitter_scores_incremental() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores_incremental() TO service_role;

CREATE OR REPLACE FUNCTION public.bitter_refresh_cities(p_city_keys text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  started timestamptz;
BEGIN
  IF p_city_keys IS NULL OR COALESCE(array_length(p_city_keys, 1), 0) = 0 THEN
    RETURN;
  END IF;
  PERFORM public.sync_bitter_score_dirty(p_city_keys);
  -- Prefer an immediate refresh so a saved receipt still updates scores
  -- in the same request. If another refresh holds the lock, leave the
  -- city dirty for the in-flight run or the scheduled incremental job.
  IF pg_catalog.pg_try_advisory_xact_lock(872314, 1) THEN
    started := clock_timestamp();
    PERFORM public.refresh_bitter_scores(p_city_keys);
    DELETE FROM public.bitter_score_dirty_cities d
    WHERE d.city_key = ANY (
      SELECT DISTINCT COALESCE(c, '') FROM unnest(p_city_keys) AS c
    )
      AND d.marked_at <= started;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.bitter_refresh_cities(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bitter_refresh_cities(text[]) TO service_role;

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

  SELECT COUNT(*) INTO missing
  FROM unnest(receipt_ids) AS rid
  WHERE NOT EXISTS (SELECT 1 FROM public.receipts r WHERE r.id = rid);

  IF missing > 0 THEN
    PERFORM public.sync_bitter_score_dirty(
      COALESCE(cities, ARRAY[]::text[]) || ARRAY(
        SELECT DISTINCT city_key FROM public.restaurant_bitter_scores
      )
    );
    IF pg_catalog.pg_try_advisory_xact_lock(872314, 1) THEN
      PERFORM public.refresh_bitter_scores();
    END IF;
  ELSE
    PERFORM public.bitter_refresh_cities(cities);
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_scores_items() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_bitter_scores_items() TO service_role;

CREATE OR REPLACE FUNCTION public.sync_bitter_scores()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cities text[];
BEGIN
  SELECT COALESCE(array_agg(DISTINCT COALESCE(r.city_key, '')), ARRAY[]::text[])
    INTO cities
  FROM public.receipts r
  WHERE r.user_id = COALESCE(NEW.id, OLD.id);

  IF COALESCE(array_length(cities, 1), 0) = 0 THEN
    SELECT COALESCE(array_agg(DISTINCT city_key), ARRAY[]::text[])
      INTO cities
    FROM public.restaurant_bitter_scores;
  END IF;

  PERFORM public.bitter_refresh_cities(cities);
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_bitter_scores() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_bitter_scores() TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_city_dish_scores(p_city_keys text[] DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  scoped boolean := p_city_keys IS NOT NULL;
  cities text[];
  receipt_cap integer := public.bitter_user_receipt_cap();
  rating_cap integer := public.bitter_user_rating_cap();
BEGIN
  IF scoped THEN
    SELECT COALESCE(array_agg(DISTINCT COALESCE(c, '')), ARRAY[]::text[])
      INTO cities
    FROM unnest(p_city_keys) AS c;
    IF COALESCE(array_length(cities, 1), 0) = 0 THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.city_dish_scores (
    city_key, restaurant_key, item_key, item_name, restaurant_name, city,
    typical_price, typical_calories, calories_per_dollar, score, band, confidence,
    sample_count, last_seen_at, vegetarian_up, vegetarian_down, updated_at
  )
  WITH visible AS MATERIALIZED (
    SELECT
      ranked.city_key,
      ranked.restaurant_key,
      ranked.item_key,
      ranked.item_name,
      ranked.restaurant_name,
      ranked.city,
      ranked.price,
      ranked.calories,
      ranked.seen_at
    FROM (
      SELECT
        COALESCE(r.city_key, '') AS city_key,
        COALESCE(r.restaurant_key, '') AS restaurant_key,
        public.item_key(li.item_name) AS item_key,
        li.item_name,
        r.restaurant_name,
        COALESCE(r.location_city, '') AS city,
        li.price,
        li.calories,
        COALESCE(r.receipt_date::timestamp AT TIME ZONE 'UTC', r.created_at) AS seen_at,
        ROW_NUMBER() OVER (
          PARTITION BY
            r.user_id,
            COALESCE(r.city_key, ''),
            COALESCE(r.restaurant_key, ''),
            public.item_key(li.item_name)
          ORDER BY r.created_at DESC, r.id, li.id
        ) AS user_rank
      FROM public.line_items li
      JOIN public.receipts r ON r.id = li.receipt_id
      JOIN public.users u ON u.id = r.user_id
      WHERE r.total > 0
        AND u.hidden_at IS NULL
        AND public.item_key(li.item_name) <> ''
        AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= receipt_cap
  ),
  visible_ratings AS MATERIALIZED (
    SELECT
      ranked.city_key,
      ranked.restaurant_key,
      ranked.item_key
    FROM (
      SELECT
        COALESCE(mr.city_key, '') AS city_key,
        COALESCE(mr.restaurant_key, '') AS restaurant_key,
        mr.item_key,
        ROW_NUMBER() OVER (
          PARTITION BY mr.user_id, mr.restaurant_key, mr.city_key, mr.item_key
          ORDER BY mr.created_at DESC, mr.id
        ) AS user_rank
      FROM public.meal_ratings mr
      JOIN public.users u ON u.id = mr.user_id
      WHERE mr.item_key IS NOT NULL
        AND NOT mr.score_excluded
        AND u.hidden_at IS NULL
        AND (NOT scoped OR COALESCE(mr.city_key, '') = ANY (cities))
    ) ranked
    WHERE ranked.user_rank <= rating_cap
  ),
  rating_counts AS MATERIALIZED (
    SELECT city_key, restaurant_key, item_key, COUNT(*)::integer AS rating_count
    FROM visible_ratings
    GROUP BY city_key, restaurant_key, item_key
  ),
  item_names AS MATERIALIZED (
    SELECT city_key, restaurant_key, item_key, item_name
    FROM (
      SELECT
        city_key, restaurant_key, item_key, item_name,
        ROW_NUMBER() OVER (
          PARTITION BY city_key, restaurant_key, item_key
          ORDER BY COUNT(*) DESC, item_name
        ) AS rn
      FROM visible
      GROUP BY city_key, restaurant_key, item_key, item_name
    ) ranked
    WHERE rn = 1
  ),
  restaurant_names AS MATERIALIZED (
    SELECT city_key, restaurant_key, restaurant_name
    FROM (
      SELECT
        city_key, restaurant_key, restaurant_name,
        ROW_NUMBER() OVER (
          PARTITION BY city_key, restaurant_key
          ORDER BY COUNT(*) DESC, restaurant_name
        ) AS rn
      FROM visible
      GROUP BY city_key, restaurant_key, restaurant_name
    ) ranked
    WHERE rn = 1
  ),
  city_names AS MATERIALIZED (
    SELECT city_key, city
    FROM (
      SELECT
        city_key, city,
        ROW_NUMBER() OVER (
          PARTITION BY city_key
          ORDER BY COUNT(*) DESC, city
        ) AS rn
      FROM visible
      GROUP BY city_key, city
    ) ranked
    WHERE rn = 1
  ),
  grouped AS MATERIALIZED (
    SELECT
      v.city_key,
      v.restaurant_key,
      v.item_key,
      public.city_dish_median(ARRAY_AGG(v.price) FILTER (WHERE v.price IS NOT NULL AND v.price > 0)) AS typical_price,
      public.city_dish_median(ARRAY_AGG(v.calories::numeric) FILTER (WHERE v.calories IS NOT NULL AND v.calories >= 0)) AS typical_calories,
      GREATEST(COUNT(*)::integer, COALESCE(MAX(rc.rating_count), 0)) AS sample_count,
      MAX(v.seen_at) AS last_seen_at
    FROM visible v
    LEFT JOIN rating_counts rc
      ON rc.city_key = v.city_key
     AND rc.restaurant_key = v.restaurant_key
     AND rc.item_key = v.item_key
    GROUP BY v.city_key, v.restaurant_key, v.item_key
  )
  SELECT
    grouped.city_key,
    grouped.restaurant_key,
    grouped.item_key,
    COALESCE(item_names.item_name, grouped.item_key),
    COALESCE(restaurant_names.restaurant_name, grouped.restaurant_key),
    COALESCE(city_names.city, grouped.city_key),
    grouped.typical_price,
    CASE
      WHEN grouped.typical_calories IS NULL THEN NULL
      ELSE ROUND(grouped.typical_calories)::integer
    END,
    CASE
      WHEN grouped.typical_price IS NULL OR grouped.typical_price <= 0 OR grouped.typical_calories IS NULL
        THEN NULL
      ELSE grouped.typical_calories / grouped.typical_price
    END,
    COALESCE(ibs.score, 50),
    COALESCE(ibs.band, public.bitter_band(COALESCE(ibs.score, 50))),
    COALESCE(ibs.confidence, public.bitter_confidence(grouped.sample_count)),
    grouped.sample_count,
    grouped.last_seen_at,
    COALESCE(tags.up_votes, 0),
    COALESCE(tags.down_votes, 0),
    now()
  FROM grouped
  LEFT JOIN item_names
    ON item_names.city_key = grouped.city_key
   AND item_names.restaurant_key = grouped.restaurant_key
   AND item_names.item_key = grouped.item_key
  LEFT JOIN restaurant_names
    ON restaurant_names.city_key = grouped.city_key
   AND restaurant_names.restaurant_key = grouped.restaurant_key
  LEFT JOIN city_names
    ON city_names.city_key = grouped.city_key
  LEFT JOIN public.item_bitter_scores ibs
    ON ibs.city_key = grouped.city_key
   AND ibs.restaurant_key = grouped.restaurant_key
   AND ibs.item_key = grouped.item_key
  LEFT JOIN public.item_tag_tallies tags
    ON tags.restaurant_name = grouped.restaurant_key
   AND tags.tag = 'vegetarian'
   AND (
     tags.item_name = grouped.item_key
     OR public.item_key(tags.item_name) = grouped.item_key
   )
  ON CONFLICT (city_key, restaurant_key, item_key) DO UPDATE SET
    item_name = EXCLUDED.item_name,
    restaurant_name = EXCLUDED.restaurant_name,
    city = EXCLUDED.city,
    typical_price = EXCLUDED.typical_price,
    typical_calories = EXCLUDED.typical_calories,
    calories_per_dollar = EXCLUDED.calories_per_dollar,
    score = EXCLUDED.score,
    band = EXCLUDED.band,
    confidence = EXCLUDED.confidence,
    sample_count = EXCLUDED.sample_count,
    last_seen_at = EXCLUDED.last_seen_at,
    vegetarian_up = EXCLUDED.vegetarian_up,
    vegetarian_down = EXCLUDED.vegetarian_down,
    updated_at = now()
  WHERE (
    city_dish_scores.item_name, city_dish_scores.restaurant_name, city_dish_scores.city,
    city_dish_scores.typical_price, city_dish_scores.typical_calories,
    city_dish_scores.calories_per_dollar, city_dish_scores.score, city_dish_scores.band,
    city_dish_scores.confidence, city_dish_scores.sample_count, city_dish_scores.last_seen_at,
    city_dish_scores.vegetarian_up, city_dish_scores.vegetarian_down
  ) IS DISTINCT FROM (
    EXCLUDED.item_name, EXCLUDED.restaurant_name, EXCLUDED.city,
    EXCLUDED.typical_price, EXCLUDED.typical_calories,
    EXCLUDED.calories_per_dollar, EXCLUDED.score, EXCLUDED.band,
    EXCLUDED.confidence, EXCLUDED.sample_count, EXCLUDED.last_seen_at,
    EXCLUDED.vegetarian_up, EXCLUDED.vegetarian_down
  );

  DELETE FROM public.city_dish_scores d
  WHERE (NOT scoped OR d.city_key = ANY (cities))
    AND NOT EXISTS (
      SELECT 1
      FROM (
        SELECT DISTINCT
          COALESCE(r.city_key, '') AS city_key,
          COALESCE(r.restaurant_key, '') AS restaurant_key,
          public.item_key(li.item_name) AS item_key
        FROM public.line_items li
        JOIN public.receipts r ON r.id = li.receipt_id
        JOIN public.users u ON u.id = r.user_id
        WHERE r.total > 0
          AND u.hidden_at IS NULL
          AND public.item_key(li.item_name) <> ''
          AND (NOT scoped OR COALESCE(r.city_key, '') = ANY (cities))
      ) visible
      WHERE visible.city_key = d.city_key
        AND visible.restaurant_key = d.restaurant_key
        AND visible.item_key = d.item_key
    );
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_city_dish_scores(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_city_dish_scores(text[]) TO service_role;

SELECT public.refresh_bitter_scores_full();


