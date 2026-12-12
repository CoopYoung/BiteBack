import { Platform } from 'react-native';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import {
  extensionFromUri,
  type ReceiptImageExtension,
} from '@/lib/receiptImage';
import { saveReceiptImageBytes } from '@/lib/receiptImageStore';

const COMPRESSED_WIDTH = 1600;

/**
 * Read a captured photo, compress it, and store it at
 * `{userId}/{receiptId}/original.jpg` (or the original extension if
 * compression is unavailable). Returns the object key saved on the receipt.
 */
export async function uploadReceiptImage(
  userId: string,
  receiptId: string,
  localUri: string
): Promise<string> {
  const prepared = await compressForUpload(localUri);
  const bytes = await readImageBytes(prepared.uri);
  return saveReceiptImageBytes(userId, receiptId, bytes, prepared.ext);
}

async function compressForUpload(
  localUri: string
): Promise<{ uri: string; ext: ReceiptImageExtension }> {
  try {
    const result = await manipulateAsync(
      localUri,
      [{ resize: { width: COMPRESSED_WIDTH } }],
      { compress: 0.7, format: SaveFormat.JPEG }
    );
    return { uri: result.uri, ext: 'jpg' };
  } catch {
    return { uri: localUri, ext: extensionFromUri(localUri) };
  }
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
