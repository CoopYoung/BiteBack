import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import {
  applyOrientation,
  decodeJpeg,
  downscaleRgb,
  encodeJpeg,
  jpegSize,
  readJpegOrientation,
} from '@/lib/jpegResize';

export interface NativeResizeTarget {
  width: number;
  height: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += alphabet[(triple >> 18) & 63] + alphabet[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? alphabet[triple & 63] : '=';
  }
  return out;
}

/**
 * Downscale a native receipt photo (JPEG) so its long edge is at most
 * maxLongEdge, re-encoded as JPEG. Returns the original uri when the photo
 * is already small, is not a baseline JPEG, or anything fails.
 */
export async function resizeNativeReceiptJpeg(
  uri: string,
  target: (width: number, height: number) => NativeResizeTarget,
  maxLongEdge: number,
  quality: number,
): Promise<string> {
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    const bytes = new Uint8Array(decode(base64));
    const size = jpegSize(bytes);
    if (!size) return uri;
    const orientation = readJpegOrientation(bytes);
    const swap = orientation >= 5;
    const shownWidth = swap ? size.height : size.width;
    const shownHeight = swap ? size.width : size.height;
    if (Math.max(shownWidth, shownHeight) <= maxLongEdge) return uri;
    const decoded = decodeJpeg(bytes);
    if (!decoded) return uri;
    const oriented = applyOrientation(decoded, orientation);
    const next = target(oriented.width, oriented.height);
    const small = downscaleRgb(oriented, next.width, next.height);
    const encoded = encodeJpeg(small, Math.round(quality * 100));
    const directory = FileSystem.cacheDirectory;
    if (!directory) return uri;
    const outUri = `${directory}receipt-scan-${Date.now()}-${Math.floor(Math.random() * 1e6)}.jpg`;
    await FileSystem.writeAsStringAsync(outUri, bytesToBase64(encoded), {
      encoding: FileSystem.EncodingType.Base64,
    });
    return outUri;
  } catch {
    return uri;
  }
}
