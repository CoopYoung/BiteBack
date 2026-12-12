/*
  Private receipt photos.

  Object key: {userId}/{receiptId}/original.{jpg|png|webp}
  receipts.image_url stores that key, not a signed URL, so a later OCR
  step can download the same object with the owner's session.

  The bucket is private. Each user can read, write, and delete only the
  first folder that matches auth.uid(). The app removes object bytes
  through the Storage API before it deletes the receipt or the account.
  SQL deletes of storage.objects are rejected, and they would leave the
  file bytes behind. delete_own_account() still attempts a SQL cleanup
  and ignores that rejection.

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
