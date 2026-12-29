import { Platform } from 'react-native';
import { resizeNativeReceiptJpeg } from '@/lib/nativeReceiptResize';

export const RECEIPT_LONG_EDGE = 1600;
export const RECEIPT_JPEG_QUALITY = 0.7;

export function receiptResizeTarget(
  width: number,
  height: number,
  maxLongEdge = RECEIPT_LONG_EDGE,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (!Number.isFinite(longEdge) || longEdge <= 0) {
    return { width, height };
  }
  if (longEdge <= maxLongEdge) return { width, height };
  const scale = maxLongEdge / longEdge;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function canUseCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

async function compressOnWeb(uri: string): Promise<string> {
  if (!canUseCanvas()) return uri;
  const image = await loadHtmlImage(uri);
  const size = receiptResizeTarget(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d');
  if (!context) return uri;
  context.drawImage(image, 0, 0, size.width, size.height);
  return canvas.toDataURL('image/jpeg', RECEIPT_JPEG_QUALITY);
}

function loadHtmlImage(uri: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read the receipt photo'));
    image.src = uri;
  });
}

/**
 * Downscale and compress a receipt photo before upload.
 * Web uses canvas (long edge 1600, JPEG 0.7). Native Expo Go has no
 * expo-image-manipulator in this repo, so baseline JPEGs are downscaled
 * with the pure TypeScript codec in lib/jpegResize.ts. Other formats and
 * any failure keep the original photo.
 */
export async function prepareReceiptImage(uri: string): Promise<string> {
  const source = uri.trim();
  if (!source) return uri;
  try {
    if (Platform.OS === 'web' || source.startsWith('blob:') || source.startsWith('data:')) {
      return await compressOnWeb(source);
    }
    return await resizeNativeReceiptJpeg(source, receiptResizeTarget, RECEIPT_LONG_EDGE, RECEIPT_JPEG_QUALITY);
  } catch {
    return source;
  }
}
