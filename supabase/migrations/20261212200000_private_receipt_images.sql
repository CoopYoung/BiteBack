/*
  Private receipt photos.

  Object key: {userId}/{receiptId}/original.{jpg|png|webp}
  receipts.image_url stores that key, not a signed URL, so a later OCR
  step can download the same object with the owner's session.

  The bucket is private. Each user can read, write, and delete only the
  first folder that matches auth.uid(). Deleting a receipt removes its
  objects. delete_own_account() already removes every object in the
  user's folder before the profile row is deleted.

  Apply this file on the hosted project (supabase db push or the SQL
  editor). No separate dashboard bucket is required.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'receipt-images',
  'receipt-images',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Anyone can read receipt images" ON storage.objects;

DROP POLICY IF EXISTS "Users can read own receipt images" ON storage.objects;
CREATE POLICY "Users can read own receipt images"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'receipt-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can update own receipt images" ON storage.objects;
CREATE POLICY "Users can update own receipt images"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'receipt-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'receipt-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE OR REPLACE FUNCTION public.delete_receipt_image()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage, pg_temp
AS $$
BEGIN
  DELETE FROM storage.objects
  WHERE bucket_id = 'receipt-images'
    AND (
      name LIKE OLD.user_id::text || '/' || OLD.id::text || '/%'
      OR name = OLD.image_url
    );
  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_receipt_image() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_receipt_image() FROM anon;
REVOKE ALL ON FUNCTION public.delete_receipt_image() FROM authenticated;

DROP TRIGGER IF EXISTS receipt_delete_image ON public.receipts;
CREATE TRIGGER receipt_delete_image
  BEFORE DELETE ON public.receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.delete_receipt_image();
