/*
  Hidden-author checks must not run under the caller's users RLS.

  A hidden profile is invisible to everyone else, so
  NOT EXISTS (SELECT ... users WHERE hidden_at IS NOT NULL) never
  matched and left that diner's posts, comments, and reviews public.

  is_user_hidden() is SECURITY DEFINER and returns only a boolean.
  SELECT policies, review summaries, and the leaderboard use it.

  set_content_hidden() turns app.moderation_write on for the
  transaction, writes hidden_at, then turns the flag off. Clients
  cannot UPDATE hidden_at.
*/

CREATE OR REPLACE FUNCTION public.is_user_hidden(p_user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = p_user
      AND hidden_at IS NOT NULL
  );
$$;

REVOKE ALL ON FUNCTION public.is_user_hidden(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_user_hidden(uuid) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Anyone can read public posts" ON public.posts;
CREATE POLICY "Anyone can read public posts"
  ON public.posts FOR SELECT
  TO anon
  USING (
    hidden_at IS NULL
    AND NOT public.is_user_hidden(user_id)
  );

DROP POLICY IF EXISTS "Authenticated users can read posts" ON public.posts;
CREATE POLICY "Authenticated users can read posts"
  ON public.posts FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (
      hidden_at IS NULL
      AND NOT public.is_user_hidden(user_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE b.blocker_id = auth.uid() AND b.blocked_id = posts.user_id
      )
    )
  );

DROP POLICY IF EXISTS "Authenticated users can read post comments" ON public.post_comments;
CREATE POLICY "Authenticated users can read post comments"
  ON public.post_comments FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (
      hidden_at IS NULL
      AND NOT public.is_user_hidden(user_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE b.blocker_id = auth.uid() AND b.blocked_id = post_comments.user_id
      )
    )
  );

DROP POLICY IF EXISTS "Anyone can read restaurant reviews" ON public.restaurant_reviews;
CREATE POLICY "Anyone can read restaurant reviews"
  ON public.restaurant_reviews FOR SELECT
  USING (
    auth.uid() = user_id
    OR (
      hidden_at IS NULL
      AND NOT public.is_user_hidden(user_id)
    )
  );

CREATE OR REPLACE FUNCTION public.get_restaurant_review_summary(
  p_restaurant text,
  p_city text DEFAULT ''
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  review_count integer,
  average_rating numeric,
  rating_1 integer,
  rating_2 integer,
  rating_3 integer,
  rating_4 integer,
  rating_5 integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    public.restaurant_key(p_restaurant) AS restaurant_key,
    CASE
      WHEN public.city_key(p_city) = '' THEN ''
      ELSE public.city_key(p_city)
    END AS city_key,
    COUNT(*)::integer AS review_count,
    CASE
      WHEN COUNT(*) = 0 THEN NULL
      ELSE ROUND(AVG(r.rating)::numeric, 1)
    END AS average_rating,
    COUNT(*) FILTER (WHERE r.rating = 1)::integer AS rating_1,
    COUNT(*) FILTER (WHERE r.rating = 2)::integer AS rating_2,
    COUNT(*) FILTER (WHERE r.rating = 3)::integer AS rating_3,
    COUNT(*) FILTER (WHERE r.rating = 4)::integer AS rating_4,
    COUNT(*) FILTER (WHERE r.rating = 5)::integer AS rating_5
  FROM public.restaurant_reviews r
  WHERE r.restaurant_key = public.restaurant_key(p_restaurant)
    AND r.hidden_at IS NULL
    AND NOT public.is_user_hidden(r.user_id)
    AND (
      public.city_key(p_city) = ''
      OR r.city_key = public.city_key(p_city)
    );
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_review_summary(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_restaurant_review_summary(text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION list_leaderboard(
  p_period TEXT,
  p_city TEXT,
  p_limit INT,
  p_offset INT
)
RETURNS TABLE (
  rank BIGINT,
  user_id UUID,
  display_name TEXT,
  city TEXT,
  best_score NUMERIC,
  total_scans INT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_city TEXT := NULLIF(TRIM(COALESCE(p_city, '')), '');
BEGIN
  IF p_period IS DISTINCT FROM 'weekly' AND p_period IS DISTINCT FROM 'alltime' THEN
    RAISE EXCEPTION 'invalid period';
  END IF;

  IF p_period = 'weekly' THEN
    RETURN QUERY
    SELECT
      ranked.place,
      ranked.person_id,
      ranked.person_name,
      ranked.person_city,
      ranked.person_score,
      ranked.person_scans
    FROM (
      SELECT
        ROW_NUMBER() OVER (ORDER BY stats.person_score DESC, stats.person_id) AS place,
        stats.person_id,
        stats.person_name,
        stats.person_city,
        stats.person_score,
        stats.person_scans
      FROM (
        SELECT
          u.id AS person_id,
          COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS person_name,
          u.city AS person_city,
          MAX(r.calories_per_dollar) AS person_score,
          COUNT(*)::INT AS person_scans
        FROM receipts r
        JOIN users u ON u.id = r.user_id
        WHERE r.total > 0
          AND r.created_at >= now() - interval '7 days'
          AND NOT public.is_user_hidden(u.id)
          AND (v_city IS NULL OR u.city = v_city)
        GROUP BY u.id, u.display_name, u.username, u.city
      ) stats
    ) ranked
    ORDER BY ranked.place
    LIMIT v_limit
    OFFSET v_offset;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    ranked.place,
    ranked.person_id,
    ranked.person_name,
    ranked.person_city,
    ranked.person_score,
    ranked.person_scans
  FROM (
    SELECT
      ROW_NUMBER() OVER (ORDER BY u.best_value_score DESC, u.id) AS place,
      u.id AS person_id,
      COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS person_name,
      u.city AS person_city,
      u.best_value_score AS person_score,
      u.total_scans AS person_scans
    FROM users u
    WHERE u.total_scans > 0
      AND NOT public.is_user_hidden(u.id)
      AND (v_city IS NULL OR u.city = v_city)
  ) ranked
  ORDER BY ranked.place
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION list_leaderboard(TEXT, TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_leaderboard(TEXT, TEXT, INT, INT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_content_hidden(
  p_target_type TEXT,
  p_target_id UUID,
  p_hidden BOOLEAN
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM set_config('app.moderation_write', 'on', true);

  IF p_target_type = 'post' THEN
    UPDATE public.posts
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSIF p_target_type = 'comment' THEN
    UPDATE public.post_comments
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSIF p_target_type = 'review' THEN
    UPDATE public.restaurant_reviews
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSIF p_target_type = 'user' THEN
    UPDATE public.users
    SET hidden_at = CASE WHEN p_hidden THEN COALESCE(hidden_at, now()) ELSE NULL END
    WHERE id = p_target_id;
  ELSE
    PERFORM set_config('app.moderation_write', 'off', true);
    RAISE EXCEPTION 'Unknown report target';
  END IF;

  PERFORM set_config('app.moderation_write', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.set_content_hidden(TEXT, UUID, BOOLEAN) FROM PUBLIC;

REVOKE UPDATE (hidden_at) ON TABLE public.posts FROM anon, authenticated;
REVOKE UPDATE (hidden_at) ON TABLE public.post_comments FROM anon, authenticated;
REVOKE UPDATE (hidden_at) ON TABLE public.restaurant_reviews FROM anon, authenticated;
REVOKE UPDATE (hidden_at) ON TABLE public.users FROM anon, authenticated;
