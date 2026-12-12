import { Platform } from 'react-native';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import { extensionFromUri, type ReceiptImageExtension } from '@/lib/receiptImage';
import { saveReceiptImageBytes } from '@/lib/receiptImageStore';

/**
 * Read a captured photo and store it at
 * `{userId}/{receiptId}/original.{ext}`. The camera and gallery picker
 * already save at quality 0.8. Returns the object key saved on the receipt.
 */
export async function uploadReceiptImage(
  userId: string,
  receiptId: string,
  localUri: string
): Promise<string> {
  const ext: ReceiptImageExtension = extensionFromUri(localUri);
  const bytes = await readImageBytes(localUri);
  return saveReceiptImageBytes(userId, receiptId, bytes, ext);
}

async function readImageBytes(uri: string): Promise<ArrayBuffer> {
  if (uri.startsWith('data:')) {
    const base64 = uri.slice(uri.indexOf(',') + 1);
    return decode(base64);
  }

  if (
    Platform.OS === 'web' ||
    uri.startsWith('blob:') ||
    uri.startsWith('http://') ||
    uri.startsWith('https://')
  ) {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error('Could not read the receipt photo');
    }
    return response.arrayBuffer();
  }

  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  return decode(base64);
}
