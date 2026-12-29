/*
  Follow-ups for Go/Avoid verdicts.

  1. A hidden verdict stays on the one-per-restaurant unique key. The
     author cannot delete that hidden row and post a replacement.
     Account deletion still cascades.
  2. posts.created_at is set by the server on insert and left unchanged
     on update. likes_count, comments_count, and shares_count start at 0.
     Clients cannot write those counters; like and comment triggers do.
  3. A Go verdict notifies at most go_verdict_notify_fanout() followers
     (500), most recent follows first.
*/

GRANT ALL ON TABLE public.go_verdict_notices TO service_role;

-- Hide/unhide updates posts. Do not rewrite the author to the moderator.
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

  IF TG_OP = 'INSERT' AND auth.role() = 'authenticated' THEN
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

REVOKE ALL ON FUNCTION public.prepare_post_verdict() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_post_verdict() TO service_role;

CREATE OR REPLACE FUNCTION public.go_verdict_notify_fanout()
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT 500;
$$;

REVOKE ALL ON FUNCTION public.go_verdict_notify_fanout() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.go_verdict_notify_fanout() TO service_role;

CREATE OR REPLACE FUNCTION public.lock_post_server_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.likes_count := 0;
    NEW.comments_count := 0;
    NEW.shares_count := 0;
    RETURN NEW;
  END IF;

  NEW.created_at := OLD.created_at;
  NEW.shares_count := OLD.shares_count;
  -- Like and comment recounts UPDATE these columns as the table owner
  -- through SECURITY DEFINER triggers. A client UPDATE can only touch
  -- verdict and caption, so restoring the old counts on a client write
  -- would be redundant; leave recounts alone by copying only when the
  -- statement did not change them... recounts do change them, so keep NEW.
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lock_post_server_fields ON public.posts;
CREATE TRIGGER lock_post_server_fields
  BEFORE INSERT OR UPDATE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.lock_post_server_fields();

REVOKE ALL ON FUNCTION public.lock_post_server_fields() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.lock_post_server_fields() TO service_role;

CREATE OR REPLACE FUNCTION public.prevent_hidden_verdict_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.verdict IS NOT NULL
     AND OLD.hidden_at IS NOT NULL
     AND pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION 'Hidden verdicts cannot be deleted';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS prevent_hidden_verdict_delete ON public.posts;
CREATE TRIGGER prevent_hidden_verdict_delete
  BEFORE DELETE ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_hidden_verdict_delete();

REVOKE ALL ON FUNCTION public.prevent_hidden_verdict_delete() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prevent_hidden_verdict_delete() TO service_role;

CREATE OR REPLACE FUNCTION public.notify_go_verdict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  follower RECORD;
  claimed INTEGER;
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
    ORDER BY f.created_at DESC, f.follower_id
    LIMIT public.go_verdict_notify_fanout()
  LOOP
    INSERT INTO public.go_verdict_notices (user_id, post_id)
    VALUES (follower.user_id, NEW.id)
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS claimed = ROW_COUNT;
    IF claimed > 0 AND NOT EXISTS (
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

REVOKE ALL ON FUNCTION public.notify_go_verdict() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_go_verdict() TO service_role;
