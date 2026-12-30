-- Reject clearly objectionable user-generated text on write.
-- Client checks in lib/contentFilter.ts use the same phrases and words.

CREATE OR REPLACE FUNCTION public.normalize_ugc_text(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT trim(regexp_replace(regexp_replace(lower(coalesce(p_value, '')), '[^a-z0-9[:space:]]', ' ', 'g'), '[[:space:]]+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.contains_objectionable_text(p_value text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  normalized text := public.normalize_ugc_text(p_value);
BEGIN
  IF normalized = '' THEN
    RETURN false;
  END IF;
  IF normalized ~ '(^| )kill yourself( |$)'
     OR normalized ~ '(^| )kill yourselves( |$)'
     OR normalized ~ '(^| )go kill yourself( |$)' THEN
    RETURN true;
  END IF;
  RETURN normalized ~ '(^| )(nigger|nigga|faggot|rape|rapist|kike|spic|chink)( |$)';
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_objectionable_ugc()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_TABLE_NAME = 'posts' THEN
    IF public.contains_objectionable_text(NEW.caption) THEN
      RAISE EXCEPTION 'This text is not allowed. Remove offensive language and try again.';
    END IF;
  ELSIF TG_TABLE_NAME = 'post_comments' THEN
    IF public.contains_objectionable_text(NEW.body) THEN
      RAISE EXCEPTION 'This text is not allowed. Remove offensive language and try again.';
    END IF;
  ELSIF TG_TABLE_NAME = 'restaurant_reviews' THEN
    IF public.contains_objectionable_text(NEW.body)
       OR public.contains_objectionable_text(NEW.restaurant_name) THEN
      RAISE EXCEPTION 'This text is not allowed. Remove offensive language and try again.';
    END IF;
  ELSIF TG_TABLE_NAME = 'users' THEN
    IF public.contains_objectionable_text(NEW.display_name)
       OR public.contains_objectionable_text(NEW.username) THEN
      RAISE EXCEPTION 'This text is not allowed. Remove offensive language and try again.';
    END IF;
  ELSIF TG_TABLE_NAME = 'receipts' THEN
    IF public.contains_objectionable_text(NEW.restaurant_name) THEN
      RAISE EXCEPTION 'This text is not allowed. Remove offensive language and try again.';
    END IF;
  ELSIF TG_TABLE_NAME = 'item_tags' OR TG_TABLE_NAME = 'item_tag_votes' THEN
    IF public.contains_objectionable_text(NEW.tag) THEN
      RAISE EXCEPTION 'This text is not allowed. Remove offensive language and try again.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS posts_reject_objectionable ON public.posts;
CREATE TRIGGER posts_reject_objectionable
  BEFORE INSERT OR UPDATE OF caption ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

DROP TRIGGER IF EXISTS post_comments_reject_objectionable ON public.post_comments;
CREATE TRIGGER post_comments_reject_objectionable
  BEFORE INSERT OR UPDATE OF body ON public.post_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

DROP TRIGGER IF EXISTS restaurant_reviews_reject_objectionable ON public.restaurant_reviews;
CREATE TRIGGER restaurant_reviews_reject_objectionable
  BEFORE INSERT OR UPDATE OF body, restaurant_name ON public.restaurant_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

DROP TRIGGER IF EXISTS users_reject_objectionable ON public.users;
CREATE TRIGGER users_reject_objectionable
  BEFORE INSERT OR UPDATE OF display_name, username ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

DROP TRIGGER IF EXISTS receipts_reject_objectionable ON public.receipts;
CREATE TRIGGER receipts_reject_objectionable
  BEFORE INSERT OR UPDATE OF restaurant_name ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

DROP TRIGGER IF EXISTS item_tags_reject_objectionable ON public.item_tags;
CREATE TRIGGER item_tags_reject_objectionable
  BEFORE INSERT OR UPDATE OF tag ON public.item_tags
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

DROP TRIGGER IF EXISTS item_tag_votes_reject_objectionable ON public.item_tag_votes;
CREATE TRIGGER item_tag_votes_reject_objectionable
  BEFORE INSERT OR UPDATE OF tag ON public.item_tag_votes
  FOR EACH ROW
  EXECUTE FUNCTION public.reject_objectionable_ugc();

REVOKE ALL ON FUNCTION public.normalize_ugc_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.contains_objectionable_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reject_objectionable_ugc() FROM PUBLIC, anon, authenticated;
