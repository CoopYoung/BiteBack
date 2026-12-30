/*
  Cold-start city progress and optional editor picks.
  Counts are aggregates only: no user ids, receipt ids, or private
  profile columns. Hidden authors, the viewer's blocks, drafts, and
  unbacked receipts stay out of the unlock counts. Unbacked scored
  receipts still appear in scan_count so the city total stays honest.
  Editor picks are moderator/admin writes, labeled in the client, and
  returned only while the city is below the Go/Avoid sample floor.
*/

CREATE OR REPLACE FUNCTION public.city_go_avoid_min_samples()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 5;
$$;

CREATE OR REPLACE FUNCTION public.city_go_avoid_min_diners()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 2;
$$;

CREATE OR REPLACE FUNCTION public.city_fallback_limit()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 5;
$$;

CREATE OR REPLACE FUNCTION public.editor_pick_note_max()
RETURNS integer
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public, pg_temp
AS $$
  SELECT 140;
$$;

REVOKE ALL ON FUNCTION public.city_go_avoid_min_samples() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.city_go_avoid_min_diners() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.city_fallback_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.editor_pick_note_max() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.city_go_avoid_min_samples() TO service_role;
GRANT EXECUTE ON FUNCTION public.city_go_avoid_min_diners() TO service_role;
GRANT EXECUTE ON FUNCTION public.city_fallback_limit() TO service_role;
GRANT EXECUTE ON FUNCTION public.editor_pick_note_max() TO service_role;

CREATE TABLE IF NOT EXISTS public.city_editor_picks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_key text NOT NULL,
  city text NOT NULL,
  country text NOT NULL DEFAULT '',
  restaurant_key text NOT NULL,
  restaurant_name text NOT NULL,
  note text NOT NULL,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT city_editor_picks_city_len CHECK (char_length(city) BETWEEN 1 AND 80),
  CONSTRAINT city_editor_picks_city_key_len CHECK (char_length(city_key) BETWEEN 1 AND 80),
  CONSTRAINT city_editor_picks_country_len CHECK (country = '' OR country ~ '^[A-Z]{2}$'),
  CONSTRAINT city_editor_picks_name_len CHECK (char_length(restaurant_name) BETWEEN 1 AND 80),
  CONSTRAINT city_editor_picks_restaurant_key_len CHECK (char_length(restaurant_key) BETWEEN 1 AND 80),
  CONSTRAINT city_editor_picks_note_len CHECK (char_length(note) BETWEEN 1 AND 140),
  CONSTRAINT city_editor_picks_unique UNIQUE (city_key, country, restaurant_key)
);

CREATE INDEX IF NOT EXISTS city_editor_picks_city_idx
  ON public.city_editor_picks (city_key, country, created_at DESC);

CREATE INDEX IF NOT EXISTS city_editor_picks_created_by_idx
  ON public.city_editor_picks (created_by);

CREATE INDEX IF NOT EXISTS idx_receipts_city_key_scored
  ON public.receipts (city_key)
  WHERE total > 0 AND city_key IS NOT NULL AND city_key <> '';

ALTER TABLE public.city_editor_picks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.city_editor_picks FROM PUBLIC, anon, authenticated;
-- Clients read and write through the RPCs below, which omit the author id.
GRANT ALL ON TABLE public.city_editor_picks TO service_role;

DROP POLICY IF EXISTS city_editor_picks_select ON public.city_editor_picks;
CREATE POLICY city_editor_picks_select
  ON public.city_editor_picks
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_moderator()));

DROP POLICY IF EXISTS city_editor_picks_insert ON public.city_editor_picks;
CREATE POLICY city_editor_picks_insert
  ON public.city_editor_picks
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_moderator());

DROP POLICY IF EXISTS city_editor_picks_update ON public.city_editor_picks;
CREATE POLICY city_editor_picks_update
  ON public.city_editor_picks
  FOR UPDATE
  TO authenticated
  USING (public.is_moderator())
  WITH CHECK (public.is_moderator());

DROP POLICY IF EXISTS city_editor_picks_delete ON public.city_editor_picks;
CREATE POLICY city_editor_picks_delete
  ON public.city_editor_picks
  FOR DELETE
  TO authenticated
  USING (public.is_moderator());

CREATE OR REPLACE FUNCTION public.city_visible_receipts(p_city_key text)
RETURNS TABLE (
  receipt_id uuid,
  user_id uuid,
  restaurant_key text,
  city_key text,
  city text,
  country text,
  score_backed boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    r.id,
    r.user_id,
    COALESCE(r.restaurant_key, ''),
    COALESCE(r.city_key, ''),
    COALESCE(r.location_city, ''),
    r.country,
    r.score_backed
  FROM public.receipts r
  LEFT JOIN public.users author ON author.id = r.user_id
  WHERE r.total > 0
    AND r.city_key IS NOT NULL
    AND r.city_key <> ''
    AND (p_city_key = '' OR r.city_key = p_city_key)
    AND author.hidden_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.user_blocks b
      WHERE b.blocker_id = (SELECT auth.uid())
        AND b.blocked_id = r.user_id
    );
$$;

REVOKE ALL ON FUNCTION public.city_visible_receipts(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.city_visible_receipts(text) TO service_role;

CREATE OR REPLACE FUNCTION public.city_has_crowd_scores(p_city_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.restaurant_bitter_scores s
    WHERE s.city_key = p_city_key
      AND s.sample_count >= public.city_go_avoid_min_samples()
      AND s.confidence IN ('med', 'high')
  );
$$;

REVOKE ALL ON FUNCTION public.city_has_crowd_scores(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.city_has_crowd_scores(text) TO service_role;

CREATE OR REPLACE FUNCTION public.get_city_progress(p_city text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city text := left(trim(COALESCE(p_city, '')), 80);
  v_city_key text := public.city_key(v_city);
  v_country text;
  v_scan integer := 0;
  v_backed integer := 0;
  v_unbacked integer := 0;
  v_diners integer := 0;
  v_restaurants integer := 0;
  v_qualifying integer := 0;
  v_go boolean := false;
  v_diner_board boolean := false;
  v_rest_board boolean := false;
  v_sparse boolean := true;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object(
      'city', v_city,
      'city_key', v_city_key,
      'country', NULL,
      'scan_count', 0,
      'backed_scan_count', 0,
      'unbacked_scan_count', 0,
      'diner_count', 0,
      'restaurant_count', 0,
      'scans_needed', public.city_go_avoid_min_samples(),
      'diners_needed', public.city_go_avoid_min_diners(),
      'go_avoid_unlocked', false,
      'diner_leaderboard_unlocked', false,
      'restaurant_leaderboard_unlocked', false,
      'sparse', true,
      'fallback_cities', '[]'::jsonb,
      'editor_picks', '[]'::jsonb
    );
  END IF;

  SELECT u.country INTO v_country
  FROM public.users u
  WHERE u.id = auth.uid();

  IF v_city_key <> '' THEN
    SELECT
      COUNT(*)::integer,
      COUNT(*) FILTER (WHERE v.score_backed)::integer,
      COUNT(*) FILTER (WHERE NOT v.score_backed)::integer,
      COUNT(DISTINCT v.user_id)::integer,
      COUNT(DISTINCT v.restaurant_key)::integer
    INTO v_scan, v_backed, v_unbacked, v_diners, v_restaurants
    FROM (
      SELECT r.score_backed, r.user_id, COALESCE(r.restaurant_key, '') AS restaurant_key
      FROM public.receipts r
      LEFT JOIN public.users author ON author.id = r.user_id
      WHERE r.total > 0
        AND r.city_key = v_city_key
        AND author.hidden_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM public.user_blocks b
          WHERE b.blocker_id = (SELECT auth.uid())
            AND b.blocked_id = r.user_id
        )
    ) v;

    SELECT COUNT(*)::integer
    INTO v_qualifying
    FROM public.restaurant_bitter_scores s
    WHERE s.city_key = v_city_key
      AND s.sample_count >= public.city_go_avoid_min_samples()
      AND s.confidence IN ('med', 'high');
  END IF;

  v_go := v_qualifying > 0;
  v_diner_board := v_diners >= 1;
  v_rest_board := v_qualifying > 0;
  v_sparse := NOT v_go;

  RETURN jsonb_build_object(
    'city', v_city,
    'city_key', v_city_key,
    'country', v_country,
    'scan_count', COALESCE(v_scan, 0),
    'backed_scan_count', COALESCE(v_backed, 0),
    'unbacked_scan_count', COALESCE(v_unbacked, 0),
    'diner_count', COALESCE(v_diners, 0),
    'restaurant_count', COALESCE(v_restaurants, 0),
    'scans_needed', GREATEST(0, public.city_go_avoid_min_samples() - COALESCE(v_backed, 0)),
    'diners_needed', GREATEST(0, public.city_go_avoid_min_diners() - COALESCE(v_diners, 0)),
    'go_avoid_unlocked', v_go,
    'diner_leaderboard_unlocked', v_diner_board,
    'restaurant_leaderboard_unlocked', v_rest_board,
    'sparse', v_sparse,
    'fallback_cities', CASE
      WHEN NOT v_sparse THEN '[]'::jsonb
      ELSE COALESCE(
        (
          SELECT jsonb_agg(row_to_json(f)::jsonb ORDER BY f.scan_count DESC, f.diner_count DESC, f.city)
          FROM (
            SELECT
              MIN(v.city) AS city,
              v.city_key,
              COUNT(*) FILTER (WHERE v.score_backed)::integer AS scan_count,
              COUNT(DISTINCT v.user_id)::integer AS diner_count
            FROM (
              SELECT
                COALESCE(r.location_city, '') AS city,
                r.city_key,
                r.user_id,
                r.country,
                r.score_backed
              FROM public.receipts r
              LEFT JOIN public.users author ON author.id = r.user_id
              WHERE r.total > 0
                AND r.city_key IS NOT NULL
                AND r.city_key <> ''
                AND author.hidden_at IS NULL
                AND NOT EXISTS (
                  SELECT 1 FROM public.user_blocks b
                  WHERE b.blocker_id = (SELECT auth.uid())
                    AND b.blocked_id = r.user_id
                )
            ) v
            WHERE v.city_key <> v_city_key
              AND (v_country IS NULL OR v.country = v_country)
            GROUP BY v.city_key
            HAVING COUNT(*) FILTER (WHERE v.score_backed) > 0
            ORDER BY 3 DESC, 4 DESC, 1
            LIMIT public.city_fallback_limit()
          ) f
        ),
        '[]'::jsonb
      )
    END,
    'editor_picks', CASE
      WHEN NOT v_sparse OR v_city_key = '' THEN '[]'::jsonb
      ELSE COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', p.id,
              'city', p.city,
              'city_key', p.city_key,
              'restaurant_name', p.restaurant_name,
              'note', p.note
            )
            ORDER BY p.created_at DESC, p.restaurant_name
          )
          FROM (
            SELECT ep.*
            FROM public.city_editor_picks ep
            WHERE ep.city_key = v_city_key
              AND ep.country = COALESCE(v_country, '')
            ORDER BY ep.created_at DESC, ep.restaurant_name
            LIMIT 8
          ) p
        ),
        '[]'::jsonb
      )
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_city_progress(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_city_progress(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_city_editor_picks(p_city text, p_country text DEFAULT NULL)
RETURNS TABLE (
  id uuid,
  city text,
  city_key text,
  restaurant_name text,
  note text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city_key text := public.city_key(left(trim(COALESCE(p_city, '')), 80));
  v_country text;
BEGIN
  IF auth.uid() IS NULL OR v_city_key = '' THEN
    RETURN;
  END IF;
  SELECT COALESCE(
    public.normalize_country_code(p_country),
    public.normalize_country_code(u.country),
    ''
  )
  INTO v_country
  FROM public.users u
  WHERE u.id = auth.uid();
  v_country := COALESCE(v_country, '');
  IF public.city_has_crowd_scores(v_city_key) AND NOT public.is_moderator() THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT p.id, p.city, p.city_key, p.restaurant_name, p.note
  FROM public.city_editor_picks p
  WHERE p.city_key = v_city_key
    AND p.country = v_country
  ORDER BY p.created_at DESC, p.restaurant_name;
END;
$$;

REVOKE ALL ON FUNCTION public.list_city_editor_picks(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_city_editor_picks(text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.upsert_city_editor_pick(
  p_city text,
  p_restaurant text,
  p_note text,
  p_country text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city text := left(trim(COALESCE(p_city, '')), 80);
  v_name text := left(trim(COALESCE(p_restaurant, '')), 80);
  v_note text := left(trim(COALESCE(p_note, '')), public.editor_pick_note_max());
  v_city_key text := public.city_key(v_city);
  v_restaurant_key text := public.restaurant_key(v_name);
  v_country text;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_moderator() THEN
    RAISE EXCEPTION 'Moderator access required';
  END IF;
  IF v_city_key = '' OR v_restaurant_key = '' OR v_note = '' THEN
    RAISE EXCEPTION 'City, restaurant, and note are required';
  END IF;
  SELECT COALESCE(
    public.normalize_country_code(p_country),
    public.normalize_country_code(u.country),
    ''
  )
  INTO v_country
  FROM public.users u
  WHERE u.id = auth.uid();
  v_country := COALESCE(v_country, '');

  INSERT INTO public.city_editor_picks (
    city_key, city, country, restaurant_key, restaurant_name, note, created_by
  ) VALUES (
    v_city_key, v_city, v_country, v_restaurant_key, v_name, v_note, auth.uid()
  )
  ON CONFLICT (city_key, country, restaurant_key) DO UPDATE
    SET city = EXCLUDED.city,
        restaurant_name = EXCLUDED.restaurant_name,
        note = EXCLUDED.note
  RETURNING city_editor_picks.id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_city_editor_pick(text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_city_editor_pick(text, text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_city_editor_pick(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_moderator() THEN
    RAISE EXCEPTION 'Moderator access required';
  END IF;
  DELETE FROM public.city_editor_picks WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_city_editor_pick(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_city_editor_pick(uuid) TO authenticated, service_role;
