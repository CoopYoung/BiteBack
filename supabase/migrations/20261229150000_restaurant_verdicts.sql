/*
  Lightweight Go/Avoid verdicts on community posts.

  A diner can post one active verdict per restaurant and city. The
  optional note lives in posts.caption (max 280). restaurant_key and
  city_key are derived server-side from a scored receipt the diner owns,
  or from the restaurant name and city. Client-supplied keys are ignored.

  Verdict inserts use their own write-rate kind (20 an hour). Edits of
  the existing verdict do not count. Hidden posts, hidden authors, and
  diners the viewer blocked stay out of the tally and Friends' picks.

  A Go verdict notifies followers whose city matches the restaurant city.
  Blocks and hidden authors skip that alert. No push delivery.
*/

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS verdict TEXT,
  ADD COLUMN IF NOT EXISTS restaurant_key TEXT,
  ADD COLUMN IF NOT EXISTS city_key TEXT,
  ADD COLUMN IF NOT EXISTS restaurant_name TEXT,
  ADD COLUMN IF NOT EXISTS city TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_verdict_check;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_verdict_check
  CHECK (verdict IS NULL OR verdict IN ('go', 'avoid'));

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_verdict_scope_check;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_verdict_scope_check
  CHECK (
    (
      verdict IS NULL
      AND restaurant_key IS NULL
      AND city_key IS NULL
      AND restaurant_name IS NULL
      AND city IS NULL
    )
    OR (
      verdict IN ('go', 'avoid')
      AND restaurant_key IS NOT NULL
      AND restaurant_key <> ''
      AND city_key IS NOT NULL
      AND restaurant_name IS NOT NULL
      AND restaurant_name <> ''
    )
  );

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_restaurant_name_len;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_restaurant_name_len
  CHECK (restaurant_name IS NULL OR char_length(restaurant_name) <= 80);

ALTER TABLE public.posts
  DROP CONSTRAINT IF EXISTS posts_city_len;
ALTER TABLE public.posts
  ADD CONSTRAINT posts_city_len
  CHECK (city IS NULL OR char_length(city) <= 80);

CREATE UNIQUE INDEX IF NOT EXISTS posts_one_verdict_per_restaurant_uidx
  ON public.posts (user_id, restaurant_key, city_key)
  WHERE verdict IS NOT NULL;

CREATE INDEX IF NOT EXISTS posts_verdict_restaurant_city_idx
  ON public.posts (restaurant_key, city_key, created_at DESC)
  WHERE verdict IS NOT NULL;

CREATE INDEX IF NOT EXISTS posts_verdict_go_city_idx
  ON public.posts (city_key, created_at DESC)
  WHERE verdict = 'go';

CREATE OR REPLACE FUNCTION public.prepare_post_verdict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  receipt_owner UUID;
  receipt_total NUMERIC;
  receipt_restaurant TEXT;
  receipt_city TEXT;
  receipt_restaurant_key TEXT;
  receipt_city_key TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.id := OLD.id;
    NEW.user_id := OLD.user_id;
    NEW.receipt_id := OLD.receipt_id;
    NEW.created_at := OLD.created_at;
    NEW.calories_per_dollar := OLD.calories_per_dollar;
    NEW.image_url := OLD.image_url;
    IF OLD.verdict IS NULL THEN
      NEW.verdict := NULL;
      NEW.restaurant_key := OLD.restaurant_key;
      NEW.city_key := OLD.city_key;
      NEW.restaurant_name := OLD.restaurant_name;
      NEW.city := OLD.city;
      NEW.caption := OLD.caption;
      RETURN NEW;
    END IF;
    NEW.restaurant_key := OLD.restaurant_key;
    NEW.city_key := OLD.city_key;
    NEW.restaurant_name := OLD.restaurant_name;
    NEW.city := OLD.city;
  END IF;

  IF auth.role() = 'authenticated' THEN
    NEW.user_id := auth.uid();
  END IF;

  IF NEW.verdict IS NULL THEN
    NEW.restaurant_key := NULL;
    NEW.city_key := NULL;
    NEW.restaurant_name := NULL;
    NEW.city := NULL;
    NEW.updated_at := COALESCE(NEW.updated_at, now());
    RETURN NEW;
  END IF;

  IF NEW.verdict NOT IN ('go', 'avoid') THEN
    RAISE EXCEPTION 'Verdict must be Go or Avoid';
  END IF;

  NEW.caption := NULLIF(btrim(COALESCE(NEW.caption, '')), '');
  IF NEW.caption IS NOT NULL AND char_length(NEW.caption) > 280 THEN
    RAISE EXCEPTION 'Note is too long';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.receipt_id IS NOT NULL THEN
      SELECT r.user_id, r.total, r.restaurant_name, r.location_city, r.restaurant_key, r.city_key
        INTO receipt_owner, receipt_total, receipt_restaurant, receipt_city,
             receipt_restaurant_key, receipt_city_key
      FROM public.receipts r
      WHERE r.id = NEW.receipt_id;

      IF receipt_owner IS NULL THEN
        RAISE EXCEPTION 'Receipt not found';
      END IF;
      IF receipt_owner IS DISTINCT FROM NEW.user_id THEN
        RAISE EXCEPTION 'You can only post a verdict from your own receipt';
      END IF;
      IF receipt_total IS NULL OR receipt_total <= 0 THEN
        RAISE EXCEPTION 'Save the receipt before posting a verdict';
      END IF;

      NEW.restaurant_name := left(btrim(COALESCE(receipt_restaurant, '')), 80);
      NEW.city := left(btrim(COALESCE(receipt_city, '')), 80);
      NEW.restaurant_key := COALESCE(NULLIF(receipt_restaurant_key, ''), public.restaurant_key(NEW.restaurant_name));
      NEW.city_key := COALESCE(receipt_city_key, public.city_key(NEW.city));
    ELSE
      NEW.restaurant_name := left(btrim(COALESCE(NEW.restaurant_name, '')), 80);
      NEW.city := left(btrim(COALESCE(NEW.city, '')), 80);
      NEW.restaurant_key := public.restaurant_key(NEW.restaurant_name);
      NEW.city_key := public.city_key(NEW.city);
    END IF;
  END IF;

  IF NEW.restaurant_key IS NULL OR NEW.restaurant_key = '' THEN
    RAISE EXCEPTION 'Restaurant is required';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prepare_post_verdict ON public.posts;
CREATE TRIGGER prepare_post_verdict
  BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_post_verdict();

REVOKE ALL ON FUNCTION public.prepare_post_verdict() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_post_verdict() TO service_role;

-- Verdict writes use their own cap. Regular score posts stay at 10 an hour.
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
  CHECK (kind IN ('post', 'comment', 'like', 'follow', 'report', 'rating', 'verdict'));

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
    IF NEW.verdict IS NOT NULL THEN
      write_kind := 'verdict';
      cap := 20;
    ELSE
      write_kind := 'post';
      cap := 10;
    END IF;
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

REVOKE ALL ON FUNCTION public.enforce_write_rate_limit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_write_rate_limit() TO service_role;

-- prepare_post_verdict sorts before enforce_post_rate_limit by name? 
-- Trigger order is alphabetical: enforce_post_rate_limit runs before
-- prepare_post_verdict. Recreate the rate-limit trigger so it runs after
-- the verdict is known. NEW.verdict is already set by the client on insert.
DROP TRIGGER IF EXISTS enforce_post_rate_limit ON public.posts;
CREATE TRIGGER enforce_post_rate_limit
  BEFORE INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_write_rate_limit();

GRANT UPDATE (verdict, caption) ON TABLE public.posts TO authenticated;

DROP POLICY IF EXISTS "Users can update own verdict posts" ON public.posts;
CREATE POLICY "Users can update own verdict posts"
  ON public.posts FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id AND verdict IS NOT NULL)
  WITH CHECK (auth.uid() = user_id AND verdict IN ('go', 'avoid'));

CREATE OR REPLACE FUNCTION public.verdict_visible(p_author uuid, p_hidden_at timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_hidden_at IS NULL
    AND NOT public.is_user_hidden(p_author)
    AND (
      auth.uid() IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM public.user_blocks b
        WHERE b.blocker_id = auth.uid()
          AND b.blocked_id = p_author
      )
    );
$$;

REVOKE ALL ON FUNCTION public.verdict_visible(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verdict_visible(uuid, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.get_restaurant_verdict_tally(
  p_restaurant text,
  p_city text DEFAULT ''
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  go_count integer,
  avoid_count integer,
  total_count integer,
  go_pct numeric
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
    COUNT(*) FILTER (WHERE p.verdict = 'go')::integer AS go_count,
    COUNT(*) FILTER (WHERE p.verdict = 'avoid')::integer AS avoid_count,
    COUNT(*)::integer AS total_count,
    CASE
      WHEN COUNT(*) = 0 THEN NULL
      ELSE ROUND((100.0 * COUNT(*) FILTER (WHERE p.verdict = 'go') / COUNT(*))::numeric, 0)
    END AS go_pct
  FROM public.posts p
  WHERE p.verdict IS NOT NULL
    AND p.restaurant_key = public.restaurant_key(p_restaurant)
    AND public.verdict_visible(p.user_id, p.hidden_at)
    AND (
      public.city_key(p_city) = ''
      OR p.city_key = public.city_key(p_city)
    );
$$;

REVOKE ALL ON FUNCTION public.get_restaurant_verdict_tally(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_restaurant_verdict_tally(text, text) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.list_friends_go_picks(
  p_city text DEFAULT '',
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  restaurant_key text,
  city_key text,
  restaurant_name text,
  city text,
  go_count integer,
  latest_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  city_filter text := public.city_key(p_city);
  row_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 20), 50));
  row_offset integer := GREATEST(0, COALESCE(p_offset, 0));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to see friends'' picks';
  END IF;

  RETURN QUERY
  WITH visible AS (
    SELECT
      p.restaurant_key,
      p.city_key,
      p.restaurant_name,
      p.city,
      COALESCE(p.updated_at, p.created_at) AS seen_at
    FROM public.posts p
    JOIN public.user_follows f
      ON f.following_id = p.user_id
     AND f.follower_id = auth.uid()
    WHERE p.verdict = 'go'
      AND COALESCE(p.updated_at, p.created_at) > now() - interval '30 days'
      AND public.verdict_visible(p.user_id, p.hidden_at)
      AND (city_filter = '' OR p.city_key = city_filter)
  ),
  grouped AS (
    SELECT
      v.restaurant_key,
      v.city_key,
      MODE() WITHIN GROUP (ORDER BY v.restaurant_name) AS restaurant_name,
      MODE() WITHIN GROUP (ORDER BY v.city) AS city,
      COUNT(*)::integer AS go_count,
      MAX(v.seen_at) AS latest_at
    FROM visible v
    GROUP BY v.restaurant_key, v.city_key
  )
  SELECT
    g.restaurant_key,
    g.city_key,
    COALESCE(g.restaurant_name, g.restaurant_key),
    COALESCE(g.city, ''),
    g.go_count,
    g.latest_at
  FROM grouped g
  ORDER BY g.latest_at DESC, g.restaurant_key
  LIMIT row_limit
  OFFSET row_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_friends_go_picks(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_friends_go_picks(text, integer, integer) TO authenticated, service_role;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check
  CHECK (kind IN ('like', 'comment', 'follow', 'go_verdict'));

CREATE OR REPLACE FUNCTION public.clear_unread_go_verdict_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.notifications
    WHERE kind = 'go_verdict'
      AND post_id = OLD.id
      AND read_at IS NULL;
    RETURN OLD;
  END IF;

  IF NEW.verdict IS DISTINCT FROM 'go' OR NEW.hidden_at IS NOT NULL THEN
    DELETE FROM public.notifications
    WHERE kind = 'go_verdict'
      AND post_id = NEW.id
      AND read_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS clear_unread_go_verdict_notification ON public.posts;
CREATE TRIGGER clear_unread_go_verdict_notification
  AFTER UPDATE OR DELETE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.clear_unread_go_verdict_notification();

CREATE OR REPLACE FUNCTION public.notify_go_verdict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  follower RECORD;
BEGIN
  IF NEW.verdict IS DISTINCT FROM 'go' THEN
    RETURN NEW;
  END IF;
  IF NEW.hidden_at IS NOT NULL OR public.is_user_hidden(NEW.user_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.verdict = 'go' THEN
    RETURN NEW;
  END IF;
  IF NEW.city_key IS NULL OR NEW.city_key = '' THEN
    RETURN NEW;
  END IF;

  FOR follower IN
    SELECT u.id AS user_id
    FROM public.user_follows f
    JOIN public.users u ON u.id = f.follower_id
    WHERE f.following_id = NEW.user_id
      AND f.follower_id <> NEW.user_id
      AND public.city_key(u.city) = NEW.city_key
      AND NOT public.is_user_hidden(u.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.user_blocks b
        WHERE (b.blocker_id = f.follower_id AND b.blocked_id = NEW.user_id)
           OR (b.blocker_id = NEW.user_id AND b.blocked_id = f.follower_id)
      )
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = follower.user_id
        AND n.actor_id = NEW.user_id
        AND n.kind = 'go_verdict'
        AND n.post_id = NEW.id
    ) THEN
      INSERT INTO public.notifications (user_id, actor_id, kind, post_id)
      VALUES (follower.user_id, NEW.user_id, 'go_verdict', NEW.id);
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_go_verdict ON public.posts;
CREATE TRIGGER notify_go_verdict
  AFTER INSERT OR UPDATE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_go_verdict();

REVOKE ALL ON FUNCTION public.clear_unread_go_verdict_notification() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_unread_go_verdict_notification() TO service_role;
REVOKE ALL ON FUNCTION public.notify_go_verdict() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_go_verdict() TO service_role;
