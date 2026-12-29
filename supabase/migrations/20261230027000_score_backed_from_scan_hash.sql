/*
  A receipt is often scanned before the row exists. scan-receipt records
  a successful read for that user and image hash. When the diner later
  inserts or updates the receipt with the same hash, a trigger sets
  score_backed. The client still cannot write score_backed. A hash that
  only another diner scanned does not back this diner's receipt.
  mark_receipt_score_backed stays available for a re-scan of a saved row.
*/

CREATE TABLE IF NOT EXISTS public.receipt_scan_successes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  image_hash TEXT NOT NULL,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT receipt_scan_successes_hash_len CHECK (char_length(image_hash) BETWEEN 8 AND 128)
);

CREATE INDEX IF NOT EXISTS receipt_scan_successes_user_hash_idx
  ON public.receipt_scan_successes (user_id, image_hash, scanned_at DESC);

ALTER TABLE public.receipt_scan_successes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.receipt_scan_successes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.receipt_scan_successes TO service_role;

CREATE OR REPLACE FUNCTION public.record_receipt_scan_success(
  p_user_id uuid,
  p_image_hash text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  hash text := lower(btrim(COALESCE(p_image_hash, '')));
BEGIN
  IF p_user_id IS NULL OR char_length(hash) < 8 OR char_length(hash) > 128 THEN
    RETURN;
  END IF;
  INSERT INTO public.receipt_scan_successes (user_id, image_hash)
  VALUES (p_user_id, hash);
END;
$$;

REVOKE ALL ON FUNCTION public.record_receipt_scan_success(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_receipt_scan_success(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.receipt_scan_backs_hash(
  p_user_id uuid,
  p_image_hash text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.receipt_scan_successes s
    WHERE s.user_id = p_user_id
      AND s.image_hash = lower(btrim(COALESCE(p_image_hash, '')))
      AND s.scanned_at > now() - interval '48 hours'
  );
$$;

REVOKE ALL ON FUNCTION public.receipt_scan_backs_hash(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_scan_backs_hash(uuid, text) TO service_role;

-- Runs after lock_receipt_score_backed so a client-supplied true is
-- cleared first, then the server-derived value is applied.
CREATE OR REPLACE FUNCTION public.set_receipt_score_backed_from_scan()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.score_backed THEN
    RETURN NEW;
  END IF;
  IF public.receipt_scan_backs_hash(NEW.user_id, NEW.image_hash) THEN
    NEW.score_backed := true;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_receipt_score_backed_from_scan() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_receipt_score_backed_from_scan() TO service_role;

DROP TRIGGER IF EXISTS set_receipt_score_backed_from_scan ON public.receipts;
CREATE TRIGGER set_receipt_score_backed_from_scan
  BEFORE INSERT OR UPDATE ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_receipt_score_backed_from_scan();
