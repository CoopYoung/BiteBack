/*
  Hide reported community content from public reads.

  posts, post_comments, restaurant_reviews, and users gain hidden_at.
  A client cannot set or clear that column. Auto-hide and moderator
  RPCs set a transaction flag before they write it.

  Public SELECT skips a hidden row. The author still reads their own
  hidden post, comment, review, or profile. Crowd review summaries
  skip hidden reviews for everyone, including the author.
  list_leaderboard skips a hidden diner.
*/

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;

ALTER TABLE public.post_comments
  ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;

ALTER TABLE public.restaurant_reviews
  ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS posts_hidden_at_idx
  ON public.posts (hidden_at)
  WHERE hidden_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS post_comments_hidden_at_idx
  ON public.post_comments (hidden_at)
  WHERE hidden_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS restaurant_reviews_hidden_at_idx
  ON public.restaurant_reviews (hidden_at)
  WHERE hidden_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS users_hidden_at_idx
  ON public.users (hidden_at)
  WHERE hidden_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.lock_hidden_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('app.moderation_write', true) IS DISTINCT FROM 'on' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.hidden_at := NULL;
    ELSE
      NEW.hidden_at := OLD.hidden_at;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lock_posts_hidden_at ON public.posts;
CREATE TRIGGER lock_posts_hidden_at
  BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_hidden_at();

DROP TRIGGER IF EXISTS lock_post_comments_hidden_at ON public.post_comments;
CREATE TRIGGER lock_post_comments_hidden_at
  BEFORE INSERT OR UPDATE ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_hidden_at();

DROP TRIGGER IF EXISTS lock_restaurant_reviews_hidden_at ON public.restaurant_reviews;
CREATE TRIGGER lock_restaurant_reviews_hidden_at
  BEFORE INSERT OR UPDATE ON public.restaurant_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_hidden_at();

DROP TRIGGER IF EXISTS lock_users_hidden_at ON public.users;
CREATE TRIGGER lock_users_hidden_at
  BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_hidden_at();

REVOKE ALL ON FUNCTION public.lock_hidden_at() FROM PUBLIC;

-- Keep hidden_at readable so the author can show the pending-review badge.
GRANT SELECT (
  id,
  username,
  display_name,
  avatar_url,
  city,
  total_scans,
  best_value_score,
  leaderboard_rank,
  created_at,
  updated_at,
  hidden_at
) ON TABLE public.users TO anon, authenticated;

DROP POLICY IF EXISTS "Users can read own data" ON public.users;
DROP POLICY IF EXISTS "Anyone can read public user profiles" ON public.users;
DROP POLICY IF EXISTS "Authenticated users can read public profiles" ON public.users;

CREATE POLICY "Users can read own data"
  ON public.users FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

CREATE POLICY "Anyone can read public user profiles"
  ON public.users FOR SELECT
  TO anon
  USING (hidden_at IS NULL);

CREATE POLICY "Authenticated users can read public profiles"
  ON public.users FOR SELECT
  TO authenticated
  USING (hidden_at IS NULL OR auth.uid() = id);

DROP POLICY IF EXISTS "Users can read own posts" ON public.posts;
DROP POLICY IF EXISTS "Anyone can read public posts" ON public.posts;
DROP POLICY IF EXISTS "Authenticated users can read posts" ON public.posts;

CREATE POLICY "Users can read own posts"
  ON public.posts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Anyone can read public posts"
  ON public.posts FOR SELECT
  TO anon
  USING (
    hidden_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = posts.user_id AND u.hidden_at IS NOT NULL
    )
  );

CREATE POLICY "Authenticated users can read posts"
  ON public.posts FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (
      hidden_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = posts.user_id AND u.hidden_at IS NOT NULL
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
      AND NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = post_comments.user_id AND u.hidden_at IS NOT NULL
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
      AND NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = restaurant_reviews.user_id AND u.hidden_at IS NOT NULL
      )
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
    AND NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = r.user_id AND u.hidden_at IS NOT NULL
    )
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
          AND u.hidden_at IS NULL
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
      AND u.hidden_at IS NULL
      AND (v_city IS NULL OR u.city = v_city)
  ) ranked
  ORDER BY ranked.place
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION list_leaderboard(TEXT, TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION list_leaderboard(TEXT, TEXT, INT, INT) TO anon, authenticated, service_role;
