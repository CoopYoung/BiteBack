import {
  contentTypeForExtension,
  extensionFromUri,
  isReceiptImagePath,
  receiptImageObjectPath,
  storagePathFromReference,
} from '@/lib/receiptImage';

const userId = '11111111-1111-4111-8111-111111111111';
const receiptId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';

describe('receipt image paths', () => {
  it('builds a stable key a later OCR step can download', () => {
    expect(receiptImageObjectPath(userId, receiptId, 'jpg')).toBe(
      `${userId}/${receiptId}/original.jpg`
    );
  });

  it('rejects path segments that could escape the user folder', () => {
    expect(() => receiptImageObjectPath('../other', receiptId, 'jpg')).toThrow(
      'Invalid receipt image path'
    );
    expect(() => receiptImageObjectPath(userId, 'a/b', 'png')).toThrow(
      'Invalid receipt image path'
    );
  });

  it('maps file extensions and content types', () => {
    expect(extensionFromUri('file:///meal.PNG?cache=1')).toBe('png');
    expect(extensionFromUri('file:///meal.jpeg')).toBe('jpg');
    expect(extensionFromUri('file:///meal.webp')).toBe('webp');
    expect(extensionFromUri('blob:http://localhost/no-ext')).toBe('jpg');
    expect(contentTypeForExtension('png')).toBe('image/png');
    expect(contentTypeForExtension('webp')).toBe('image/webp');
    expect(contentTypeForExtension('jpg')).toBe('image/jpeg');
  });

  it('recognizes object keys and extracts them from stored URLs', () => {
    const path = `${userId}/${receiptId}/original.jpg`;
    expect(isReceiptImagePath(path)).toBe(true);
    expect(isReceiptImagePath('file:///meal.jpg')).toBe(false);
    expect(isReceiptImagePath(`${userId}/original.jpg`)).toBe(false);

    const signed =
      `https://project.supabase.co/storage/v1/object/sign/receipt-images/${path}?token=abc`;
    expect(storagePathFromReference(path)).toBe(path);
    expect(storagePathFromReference(signed)).toBe(path);
    expect(storagePathFromReference('https://example.com/other.jpg')).toBeNull();
  });
});
