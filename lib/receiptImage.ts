export const RECEIPT_IMAGE_BUCKET = 'receipt-images';

export const RECEIPT_IMAGE_EXTENSIONS = ['jpg', 'png', 'webp'] as const;

export type ReceiptImageExtension = (typeof RECEIPT_IMAGE_EXTENSIONS)[number];

const OBJECT_PATH = /^[^/\\]+\/[^/\\]+\/original\.(jpg|png|webp)$/;

/**
 * Object key for one receipt photo.
 * A later OCR step reads `receipts.image_url` and downloads this object
 * from the private `receipt-images` bucket with the owner's session.
 * Shape: `{userId}/{receiptId}/original.{jpg|png|webp}`.
 */
export function receiptImageObjectPath(
  userId: string,
  receiptId: string,
  ext: ReceiptImageExtension
): string {
  return `${pathSegment(userId)}/${pathSegment(receiptId)}/original.${ext}`;
}

export function extensionFromUri(uri: string): ReceiptImageExtension {
  const path = uri.split('?')[0] ?? '';
  const ext = path.split('.').pop()?.toLowerCase();
  if (ext === 'png' || ext === 'webp') return ext;
  return 'jpg';
}

export function contentTypeForExtension(ext: ReceiptImageExtension): string {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

export function isReceiptImagePath(value: string): boolean {
  return OBJECT_PATH.test(value);
}

/** Accept a storage key or a URL that still contains the object key. */
export function storagePathFromReference(value: string): string | null {
  if (isReceiptImagePath(value)) return value;

  const marker = `/${RECEIPT_IMAGE_BUCKET}/`;
  const index = value.indexOf(marker);
  if (index === -1) return null;

  const raw = (value.slice(index + marker.length).split('?')[0] ?? '').trim();
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  return isReceiptImagePath(decoded) ? decoded : null;
}

function pathSegment(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || /[/\\]|\.\./.test(trimmed)) {
    throw new Error('Invalid receipt image path');
  }
  return trimmed;
}
