import { Platform } from 'react-native';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';

const HEX = '0123456789abcdef';

function bytesToHex(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let hex = '';
  for (let index = 0; index < view.length; index += 1) {
    const value = view[index] ?? 0;
    hex += HEX[(value >> 4) & 0xf];
    hex += HEX[value & 0xf];
  }
  return hex;
}

function normalizeHash(value: string | null | undefined): string | null {
  const hash = value?.trim().toLowerCase() ?? '';
  return hash.length > 0 ? hash : null;
}

async function hashWithSubtle(bytes: ArrayBuffer): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const digest = await subtle.digest('SHA-256', bytes);
  return bytesToHex(digest);
}

async function readWebBytes(uri: string): Promise<ArrayBuffer> {
  if (uri.startsWith('data:')) {
    const base64 = uri.slice(uri.indexOf(',') + 1);
    return decode(base64);
  }
  const response = await fetch(uri);
  if (!response.ok) {
    throw new Error('Could not read the receipt photo');
  }
  return response.arrayBuffer();
}

function usesWebHash(uri: string): boolean {
  return (
    Platform.OS === 'web' ||
    uri.startsWith('blob:') ||
    uri.startsWith('data:') ||
    uri.startsWith('http://') ||
    uri.startsWith('https://')
  );
}

/**
 * Content hash of a receipt photo.
 * Native Expo Go uses expo-file-system's MD5. Web uses SHA-256 from
 * crypto.subtle. A failed read returns null so saving is not blocked.
 */
export async function hashReceiptImage(uri: string | null | undefined): Promise<string | null> {
  const source = uri?.trim() ?? '';
  if (!source) return null;

  try {
    if (usesWebHash(source)) {
      return normalizeHash(await hashWithSubtle(await readWebBytes(source)));
    }

    const info = await FileSystem.getInfoAsync(source, { md5: true });
    if (!info.exists || info.isDirectory) return null;
    return normalizeHash(info.md5);
  } catch {
    return null;
  }
}
