import { supabase } from '@/lib/supabase';
import {
  RECEIPT_IMAGE_BUCKET,
  contentTypeForExtension,
  isReceiptImagePath,
  receiptImageObjectPath,
  storagePathFromReference,
  type ReceiptImageExtension,
} from '@/lib/receiptImage';

const SIGNED_URL_SECONDS = 60 * 60;

/**
 * Upload bytes to the private bucket and store the object key on the receipt.
 * The row keeps the key, not a signed URL, so a later OCR job can read it.
 */
export async function saveReceiptImageBytes(
  userId: string,
  receiptId: string,
  bytes: ArrayBuffer,
  ext: ReceiptImageExtension
): Promise<string> {
  if (bytes.byteLength === 0) {
    throw new Error('Failed to upload image: empty file');
  }

  const filePath = receiptImageObjectPath(userId, receiptId, ext);
  const { error } = await supabase.storage.from(RECEIPT_IMAGE_BUCKET).upload(filePath, bytes, {
    contentType: contentTypeForExtension(ext),
    upsert: true,
  });
  if (error) throw new Error(`Failed to upload image: ${error.message}`);

  const { error: linkError } = await supabase
    .from('receipts')
    .update({ image_url: filePath })
    .eq('id', receiptId)
    .select('id')
    .single();
  if (linkError) throw new Error(`Failed to link receipt image: ${linkError.message}`);

  return filePath;
}

/** Short-lived URL for the results screen. The bucket is not public. */
export async function getReceiptImageUrl(imagePath: string): Promise<string> {
  const filePath = storagePathFromReference(imagePath);
  if (!filePath || !isReceiptImagePath(filePath)) {
    throw new Error('Receipt photo is not in storage');
  }

  const { data, error } = await supabase.storage
    .from(RECEIPT_IMAGE_BUCKET)
    .createSignedUrl(filePath, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) {
    throw new Error(`Failed to load receipt photo: ${error?.message ?? 'missing signed url'}`);
  }
  return data.signedUrl;
}

export async function deleteReceiptImage(imagePath: string): Promise<void> {
  const filePath = storagePathFromReference(imagePath);
  if (!filePath) return;

  const { error } = await supabase.storage.from(RECEIPT_IMAGE_BUCKET).remove([filePath]);
  if (error) throw new Error(`Failed to delete receipt photo: ${error.message}`);
}

/** Remove every object under the signed-in user's folder. */
export async function removeUserReceiptImages(): Promise<void> {
  const { data, error: userError } = await supabase.auth.getUser();
  if (userError) throw new Error(`Failed to delete receipt photo: ${userError.message}`);
  const userId = data.user?.id;
  if (!userId) return;

  const { data: entries, error: listError } = await supabase.storage
    .from(RECEIPT_IMAGE_BUCKET)
    .list(userId);
  if (listError) throw new Error(`Failed to delete receipt photo: ${listError.message}`);

  const paths: string[] = [];
  for (const entry of entries ?? []) {
    if (!entry.name) continue;
    const prefix = `${userId}/${entry.name}`;
    const { data: nested, error: nestedError } = await supabase.storage
      .from(RECEIPT_IMAGE_BUCKET)
      .list(prefix);
    if (nestedError) throw new Error(`Failed to delete receipt photo: ${nestedError.message}`);
    const files = (nested ?? []).filter((file) => file.name);
    if (files.length > 0) {
      for (const file of files) {
        paths.push(`${prefix}/${file.name}`);
      }
      continue;
    }
    if (entry.id) paths.push(prefix);
  }

  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(RECEIPT_IMAGE_BUCKET).remove(paths);
  if (error) throw new Error(`Failed to delete receipt photo: ${error.message}`);
}
