import { applyOrientation, type RgbImage } from '@/lib/jpegResize';
import { loadReceiptPhotoRgb, writeReceiptPhotoRgb } from '@/lib/receiptPhotoLoad';

export function rotateReceiptRgb(image: RgbImage, quarterTurns: number): RgbImage {
  const turns = ((quarterTurns % 4) + 4) % 4;
  if (turns === 0) return image;
  if (turns === 1) return applyOrientation(image, 6);
  if (turns === 2) return applyOrientation(image, 3);
  return applyOrientation(image, 8);
}

export function cropReceiptRgb(
  image: RgbImage,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): RgbImage {
  const minX = Math.max(0, Math.min(image.width - 1, Math.floor(bounds.minX)));
  const minY = Math.max(0, Math.min(image.height - 1, Math.floor(bounds.minY)));
  const maxX = Math.max(minX + 1, Math.min(image.width, Math.ceil(bounds.maxX)));
  const maxY = Math.max(minY + 1, Math.min(image.height, Math.ceil(bounds.maxY)));
  const width = maxX - minX;
  const height = maxY - minY;
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const src = ((minY + y) * image.width + (minX + x)) * 3;
      const dst = (y * width + x) * 3;
      data[dst] = image.data[src] ?? 0;
      data[dst + 1] = image.data[src + 1] ?? 0;
      data[dst + 2] = image.data[src + 2] ?? 0;
    }
  }
  return { width, height, data };
}

function lumaAt(image: RgbImage, x: number, y: number): number {
  const o = (y * image.width + x) * 3;
  return 0.299 * (image.data[o] ?? 0) + 0.587 * (image.data[o + 1] ?? 0) + 0.114 * (image.data[o + 2] ?? 0);
}

/** Light paper bounds with a small margin. Null when a receipt is not obvious. */
export function detectReceiptCropBounds(
  image: RgbImage,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const step = Math.max(1, Math.floor(Math.min(image.width, image.height) / 180));
  let paper = 0;
  let total = 0;
  let minX = image.width;
  let minY = image.height;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < image.height; y += step) {
    for (let x = 0; x < image.width; x += step) {
      total += 1;
      if (lumaAt(image, x, y) < 158) continue;
      paper += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (total === 0) return null;
  const fraction = paper / total;
  if (fraction < 0.18 || fraction > 0.94) return null;
  const padX = Math.round(image.width * 0.03);
  const padY = Math.round(image.height * 0.03);
  const bounds = {
    minX: Math.max(0, minX - padX),
    minY: Math.max(0, minY - padY),
    maxX: Math.min(image.width, maxX + padX),
    maxY: Math.min(image.height, maxY + padY),
  };
  const croppedW = bounds.maxX - bounds.minX;
  const croppedH = bounds.maxY - bounds.minY;
  if (croppedW >= image.width * 0.96 && croppedH >= image.height * 0.96) return null;
  if (croppedW < 32 || croppedH < 32) return null;
  return bounds;
}

export async function rotateReceiptPhotoUri(uri: string, quarterTurns: number): Promise<string> {
  const image = await loadReceiptPhotoRgb(uri);
  if (!image) return uri;
  return writeReceiptPhotoRgb(rotateReceiptRgb(image, quarterTurns));
}

export async function cropReceiptPhotoUri(uri: string): Promise<string> {
  const image = await loadReceiptPhotoRgb(uri);
  if (!image) return uri;
  const bounds = detectReceiptCropBounds(image);
  if (!bounds) return uri;
  return writeReceiptPhotoRgb(cropReceiptRgb(image, bounds));
}

export async function receiptPhotoCanEdit(uri: string): Promise<boolean> {
  return (await loadReceiptPhotoRgb(uri)) != null;
}
