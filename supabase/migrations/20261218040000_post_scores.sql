/*
  Community posts keep a snapshot of the shared calories-per-dollar score.

  Receipts stay private. The home feed reads posts, so the score is copied
  from the author's own scored receipt when the post is inserted. A value
  sent by the client is ignored. A draft, or another diner's receipt, leaves
  the score empty.
*/

ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS calories_per_dollar numeric;

UPDATE public.posts
SET calories_per_dollar = receipts.calories_per_dollar
FROM public.receipts
WHERE posts.receipt_id = receipts.id
  AND posts.calories_per_dollar IS NULL
  AND receipts.total > 0;

CREATE OR REPLACE FUNCTION public.snapshot_post_score()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.calories_per_dollar := NULL;
  IF NEW.receipt_id IS NOT NULL THEN
    SELECT receipts.calories_per_dollar
      INTO NEW.calories_per_dollar
    FROM public.receipts
    WHERE receipts.id = NEW.receipt_id
      AND receipts.user_id = NEW.user_id
      AND receipts.total > 0;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS snapshot_post_score ON public.posts;
CREATE TRIGGER snapshot_post_score
  BEFORE INSERT ON public.posts
  FOR EACH ROW
  EXECUTE FUNCTION public.snapshot_post_score();

REVOKE ALL ON FUNCTION public.snapshot_post_score() FROM PUBLIC;
