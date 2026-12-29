import {
  applyOrientation,
  decodeJpeg,
  encodeJpeg,
  readJpegOrientation,
  upscaleRgb,
} from '../jpegResize.ts';

/**
 * Small receipt photos lose text detail when the vision model tiles them at
 * low resolution. Photos whose long edge is under SMALL_IMAGE_LONG_EDGE are
 * enlarged toward TARGET_LONG_EDGE (at most MAX_UPSCALE) before they are sent.
 * Larger photos, PNG/WebP, and anything the baseline JPEG decoder cannot read
 * are sent unchanged.
 */
export const SMALL_IMAGE_LONG_EDGE = 600;
export const TARGET_LONG_EDGE = 700;
export const MAX_UPSCALE = 3;

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const binary = atob(base64.replace(/\s/g, ''));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export function upscaleFactorFor(width: number, height: number): number {
  const longEdge = Math.max(width, height);
  if (!Number.isFinite(longEdge) || longEdge <= 0 || longEdge >= SMALL_IMAGE_LONG_EDGE) return 1;
  return Math.min(MAX_UPSCALE, TARGET_LONG_EDGE / longEdge);
}

export function prepareScanImage(
  imageBase64: string,
  mimeType: string,
): { imageBase64: string; mimeType: string; upscaled: boolean } {
  const unchanged = { imageBase64, mimeType, upscaled: false };
  if (!/jpe?g/i.test(mimeType)) return unchanged;
  const bytes = base64ToBytes(imageBase64);
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return unchanged;
  try {
    const decoded = decodeJpeg(bytes);
    if (!decoded) return unchanged;
    const image = applyOrientation(decoded, readJpegOrientation(bytes));
    const factor = upscaleFactorFor(image.width, image.height);
    if (factor <= 1.05) return unchanged;
    const enlarged = upscaleRgb(image, image.width * factor, image.height * factor);
    const encoded = encodeJpeg(enlarged, 90);
    return { imageBase64: bytesToBase64(encoded), mimeType: 'image/jpeg', upscaled: true };
  } catch {
    return unchanged;
  }
}
