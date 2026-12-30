import {
  applyOrientation,
  decodeJpeg,
  downscaleRgb,
  encodeJpeg,
  readJpegOrientation,
  upscaleRgb,
  type RgbImage,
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
export const LOW_CONTRAST = 0.28;
export const LOW_SHARPNESS = 12;

export interface ScanImageQuality {
  contrast: number;
  sharpness: number;
  longEdge: number;
  rotated: boolean;
  deskewed: boolean;
  enhanced: boolean;
  poor: boolean;
}

export interface PreparedScanImage {
  imageBase64: string;
  mimeType: string;
  upscaled: boolean;
  quality: ScanImageQuality | null;
}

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

function luminanceAt(image: RgbImage, x: number, y: number): number {
  const o = (y * image.width + x) * 3;
  return 0.299 * (image.data[o] ?? 0) + 0.587 * (image.data[o + 1] ?? 0) + 0.114 * (image.data[o + 2] ?? 0);
}

function percentileBounds(image: RgbImage): { low: number; high: number } {
  const hist = new Uint32Array(256);
  const step = Math.max(1, Math.floor((image.width * image.height) / 20_000));
  let count = 0;
  for (let i = 0; i < image.width * image.height; i += step) {
    const x = i % image.width;
    const y = Math.floor(i / image.width);
    hist[Math.max(0, Math.min(255, Math.round(luminanceAt(image, x, y))))] += 1;
    count += 1;
  }
  const lowTarget = count * 0.02;
  const highTarget = count * 0.98;
  let seen = 0;
  let low = 0;
  let high = 255;
  for (let v = 0; v < 256; v += 1) {
    seen += hist[v] ?? 0;
    if (seen >= lowTarget) {
      low = v;
      break;
    }
  }
  seen = 0;
  for (let v = 0; v < 256; v += 1) {
    seen += hist[v] ?? 0;
    if (seen >= highTarget) {
      high = v;
      break;
    }
  }
  return { low, high };
}

export function measureContrast(image: RgbImage): number {
  const { low, high } = percentileBounds(image);
  return Math.max(0, high - low) / 255;
}

export function measureSharpness(image: RgbImage): number {
  const sample = image.width > 240 ? downscaleRgb(image, 240, Math.max(1, Math.round((240 * image.height) / image.width))) : image;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < sample.height - 1; y += 1) {
    for (let x = 1; x < sample.width - 1; x += 1) {
      const lap =
        luminanceAt(sample, x, y - 1) +
        luminanceAt(sample, x, y + 1) +
        luminanceAt(sample, x - 1, y) +
        luminanceAt(sample, x + 1, y) -
        4 * luminanceAt(sample, x, y);
      sum += lap;
      sumSq += lap * lap;
      n += 1;
    }
  }
  if (n === 0) return 0;
  const mean = sum / n;
  return Math.max(0, sumSq / n - mean * mean);
}

function stretchContrast(image: RgbImage): RgbImage {
  const { low, high } = percentileBounds(image);
  if (high - low < 8) return image;
  const scale = 255 / (high - low);
  const data = new Uint8Array(image.data.length);
  for (let i = 0; i < image.data.length; i += 1) {
    data[i] = Math.max(0, Math.min(255, Math.round(((image.data[i] ?? 0) - low) * scale)));
  }
  return { width: image.width, height: image.height, data };
}

function edgeEnergy(image: RgbImage): { horizontal: number; vertical: number } {
  const sample = image.width > 180 ? downscaleRgb(image, 180, Math.max(1, Math.round((180 * image.height) / image.width))) : image;
  let horizontal = 0;
  let vertical = 0;
  for (let y = 1; y < sample.height; y += 1) {
    for (let x = 1; x < sample.width; x += 1) {
      const here = luminanceAt(sample, x, y);
      horizontal += Math.abs(here - luminanceAt(sample, x, y - 1));
      vertical += Math.abs(here - luminanceAt(sample, x - 1, y));
    }
  }
  return { horizontal, vertical };
}

function analysisImage(image: RgbImage): RgbImage {
  const longEdge = Math.max(image.width, image.height);
  if (longEdge <= 800) return image;
  const scale = 800 / longEdge;
  return downscaleRgb(image, Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
}

function qualityOf(
  image: RgbImage,
  flags: { rotated: boolean; deskewed: boolean; enhanced: boolean },
  measured?: { contrast: number; sharpness: number },
): ScanImageQuality {
  const sample = analysisImage(image);
  const contrast = measured?.contrast ?? measureContrast(sample);
  const sharpness = measured?.sharpness ?? measureSharpness(sample);
  const longEdge = Math.max(image.width, image.height);
  const poor = contrast < LOW_CONTRAST || sharpness < LOW_SHARPNESS || longEdge < 400;
  return { contrast, sharpness, longEdge, ...flags, poor };
}

export function prepareScanImage(imageBase64: string, mimeType: string): PreparedScanImage {
  const unchanged: PreparedScanImage = { imageBase64, mimeType, upscaled: false, quality: null };
  if (!/jpe?g/i.test(mimeType)) return unchanged;
  const bytes = base64ToBytes(imageBase64);
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return unchanged;
  try {
    const decoded = decodeJpeg(bytes);
    if (!decoded) return unchanged;
    let image = applyOrientation(decoded, readJpegOrientation(bytes));
    let rotated = false;
    let deskewed = false;
    let enhanced = false;
    let upscaled = false;

    const sample = analysisImage(image);
    const energy = edgeEnergy(sample);
    if (image.width > image.height * 1.3 && energy.vertical > energy.horizontal * 1.25) {
      image = applyOrientation(image, 6);
      rotated = true;
    }

    // Deskew stays off: on readable receipts it tilted the photo further and the reads got worse.
    const contrastBeforeEnhance = measureContrast(analysisImage(image));
    const sharpnessBeforeEnhance = measureSharpness(analysisImage(image));
    if (contrastBeforeEnhance < LOW_CONTRAST) {
      image = stretchContrast(image);
      enhanced = true;
    }

    const factor = upscaleFactorFor(image.width, image.height);
    if (factor > 1.05) {
      image = upscaleRgb(image, image.width * factor, image.height * factor);
      upscaled = true;
    }

    const quality = qualityOf(image, { rotated, deskewed, enhanced }, {
      contrast: contrastBeforeEnhance,
      sharpness: sharpnessBeforeEnhance,
    });
    if (!rotated && !deskewed && !enhanced && !upscaled) {
      return { imageBase64, mimeType, upscaled: false, quality };
    }
    const encoded = encodeJpeg(image, 90);
    return { imageBase64: bytesToBase64(encoded), mimeType: 'image/jpeg', upscaled, quality };
  } catch {
    return unchanged;
  }
}
