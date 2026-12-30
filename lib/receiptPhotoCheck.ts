import { downscaleRgb, type RgbImage } from '@/lib/jpegResize';
import { measureContrast, measureSharpness } from '@/lib/scanLogic/scanImagePrep';

/**
 * On-device receipt photo checks, run before a paid vision scan.
 *
 * Thresholds come from the PR #81 degradation table:
 * - faded and JPEG-15 copies read as well as clean photos, so low contrast
 *   alone does not warn.
 * - down300 (long edge 300) dropped dates to 3/7. Warn below 480 so a
 *   300–400 px photo is caught, while a typical phone photo still passes.
 * - blur1 hurt line prices (23/36) and dates (5/7). blur2 was unreadably
 *   blurry and often returned not_receipt after spending a call.
 * - shadow dropped full passes to 4/8, mostly from shifted line prices.
 * - Real low-light photos 24 and 25 failed with no server warning.
 *
 * Checks stay conservative: a photo that cannot be decoded is treated as
 * usable so a good scan is never blocked by the pre-check itself.
 */

export const PRECHECK_MIN_LONG_EDGE = 480;
export const PRECHECK_BLUR_SHARPNESS = 18;
export const PRECHECK_HEAVY_BLUR_SHARPNESS = 8;
export const PRECHECK_DARK_MEAN = 52;
export const PRECHECK_DARK_RECEIPT_MEAN = 78;
export const PRECHECK_BRIGHT_MEAN = 228;
export const PRECHECK_OVEREXPOSE_FRACTION = 0.42;
export const PRECHECK_SHADOW_TILE_RATIO = 0.34;
export const PRECHECK_CROP_MARGIN = 0.018;
export const PRECHECK_PAPER_MIN = 0.18;
export const PRECHECK_PAPER_MAX = 0.94;

export type ReceiptPhotoIssueCode =
  | 'too_small'
  | 'blurry'
  | 'too_dark'
  | 'overexposed'
  | 'shadow'
  | 'cropped';

export interface ReceiptPhotoIssue {
  code: ReceiptPhotoIssueCode;
  reason: string;
}

export interface ReceiptPhotoCheck {
  ok: boolean;
  skipped: boolean;
  issues: ReceiptPhotoIssue[];
  metrics: {
    width: number;
    height: number;
    longEdge: number;
    meanLuma: number;
    contrast: number;
    sharpness: number;
    paperFraction: number;
  } | null;
}

const ISSUE_COPY: Record<ReceiptPhotoIssueCode, string> = {
  too_small: 'This photo is too small. Move closer so the receipt fills the frame.',
  blurry: 'This photo looks blurry. Hold still and retake it.',
  too_dark: 'This photo is too dark. Use better light and retake it.',
  overexposed: 'This photo is washed out. Move out of glare and retake it.',
  shadow: 'A shadow covers part of the receipt. Flatten it in even light and retake it.',
  cropped: 'The receipt edges look cut off. Include the whole receipt, including the top and date.',
};

function lumaAt(image: RgbImage, x: number, y: number): number {
  const o = (y * image.width + x) * 3;
  return 0.299 * (image.data[o] ?? 0) + 0.587 * (image.data[o + 1] ?? 0) + 0.114 * (image.data[o + 2] ?? 0);
}

function analysisImage(image: RgbImage): RgbImage {
  const longEdge = Math.max(image.width, image.height);
  if (longEdge <= 800) return image;
  const scale = 800 / longEdge;
  return downscaleRgb(
    image,
    Math.max(1, Math.round(image.width * scale)),
    Math.max(1, Math.round(image.height * scale)),
  );
}

function meanLuma(image: RgbImage): { mean: number; overexposed: number } {
  const step = Math.max(1, Math.floor((image.width * image.height) / 20_000));
  let sum = 0;
  let bright = 0;
  let count = 0;
  for (let i = 0; i < image.width * image.height; i += step) {
    const x = i % image.width;
    const y = Math.floor(i / image.width);
    const luma = lumaAt(image, x, y);
    sum += luma;
    if (luma >= 250) bright += 1;
    count += 1;
  }
  if (count === 0) return { mean: 0, overexposed: 0 };
  return { mean: sum / count, overexposed: bright / count };
}

interface PaperRegion {
  fraction: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  mean: number;
}

function detectPaper(image: RgbImage): PaperRegion | null {
  const step = Math.max(1, Math.floor(Math.min(image.width, image.height) / 180));
  let paper = 0;
  let total = 0;
  let minX = image.width;
  let minY = image.height;
  let maxX = 0;
  let maxY = 0;
  let lumaSum = 0;
  for (let y = 0; y < image.height; y += step) {
    for (let x = 0; x < image.width; x += step) {
      total += 1;
      const luma = lumaAt(image, x, y);
      if (luma < 158) continue;
      paper += 1;
      lumaSum += luma;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (total === 0 || paper === 0) return null;
  const fraction = paper / total;
  if (fraction < PRECHECK_PAPER_MIN || fraction > PRECHECK_PAPER_MAX) return null;
  return {
    fraction,
    minX,
    minY,
    maxX,
    maxY,
    mean: lumaSum / paper,
  };
}

function stripLooksLikeReceipt(
  image: RgbImage,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
): boolean {
  let sum = 0;
  let n = 0;
  let lit = 0;
  const stepX = Math.max(1, Math.floor(Math.max(1, x1 - x0) / 12));
  const stepY = Math.max(1, Math.floor(Math.max(1, y1 - y0) / 12));
  for (let y = y0; y < y1; y += stepY) {
    for (let x = x0; x < x1; x += stepX) {
      const luma = lumaAt(
        image,
        Math.min(image.width - 1, Math.max(0, x)),
        Math.min(image.height - 1, Math.max(0, y)),
      );
      sum += luma;
      if (luma >= 48) lit += 1;
      n += 1;
    }
  }
  if (n === 0) return false;
  return sum / n >= 40 || lit / n >= 0.2;
}

/** Grow the bright-paper box over neighbouring receipt pixels that a shadow darkened. */
function expandPaperForShadow(image: RgbImage, paper: PaperRegion): PaperRegion {
  let { minX, minY, maxX, maxY } = paper;
  const band = Math.max(2, Math.round(Math.min(image.width, image.height) * 0.04));
  while (minY > 0 && stripLooksLikeReceipt(image, minX, maxX + 1, Math.max(0, minY - band), minY)) {
    minY = Math.max(0, minY - band);
  }
  while (maxY < image.height - 1 && stripLooksLikeReceipt(image, minX, maxX + 1, maxY + 1, Math.min(image.height, maxY + 1 + band))) {
    maxY = Math.min(image.height - 1, maxY + band);
  }
  while (minX > 0 && stripLooksLikeReceipt(image, Math.max(0, minX - band), minX, minY, maxY + 1)) {
    minX = Math.max(0, minX - band);
  }
  while (maxX < image.width - 1 && stripLooksLikeReceipt(image, maxX + 1, Math.min(image.width, maxX + 1 + band), minY, maxY + 1)) {
    maxX = Math.min(image.width - 1, maxX + band);
  }
  return { ...paper, minX, minY, maxX, maxY };
}

function shadowCoverage(image: RgbImage, paper: PaperRegion): number {
  const region = expandPaperForShadow(image, paper);
  const cols = 4;
  const rows = 6;
  // Score every pixel in the expanded receipt box. Shadowed paper drops
  // below the bright-paper cutoff and would otherwise leave the region.
  const width = Math.max(1, region.maxX - region.minX);
  const height = Math.max(1, region.maxY - region.minY);
  let darkTiles = 0;
  let tiles = 0;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x0 = region.minX + Math.floor((col * width) / cols);
      const x1 = region.minX + Math.floor(((col + 1) * width) / cols);
      const y0 = region.minY + Math.floor((row * height) / rows);
      const y1 = region.minY + Math.floor(((row + 1) * height) / rows);
      let sum = 0;
      let n = 0;
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
      const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
      for (let y = y0; y < y1; y += stepY) {
        for (let x = x0; x < x1; x += stepX) {
          sum += lumaAt(image, Math.min(image.width - 1, x), Math.min(image.height - 1, y));
          n += 1;
        }
      }
      if (n === 0) continue;
      tiles += 1;
      if (sum / n < paper.mean * 0.62) darkTiles += 1;
    }
  }
  return tiles === 0 ? 0 : darkTiles / tiles;
}

function paperTouchesEdge(image: RgbImage, paper: PaperRegion): boolean {
  const marginX = Math.max(2, Math.round(image.width * PRECHECK_CROP_MARGIN));
  const marginY = Math.max(2, Math.round(image.height * PRECHECK_CROP_MARGIN));
  const touches =
    (paper.minX <= marginX ? 1 : 0) +
    (paper.minY <= marginY ? 1 : 0) +
    (paper.maxX >= image.width - 1 - marginX ? 1 : 0) +
    (paper.maxY >= image.height - 1 - marginY ? 1 : 0);
  const paperWidth = paper.maxX - paper.minX;
  const paperHeight = paper.maxY - paper.minY;
  const fillsFrame = paperWidth >= image.width * 0.92 && paperHeight >= image.height * 0.92;
  return touches >= 2 || (touches >= 1 && fillsFrame);
}

export function checkReceiptPhotoRgb(image: RgbImage): ReceiptPhotoCheck {
  const sample = analysisImage(image);
  const longEdge = Math.max(image.width, image.height);
  const contrast = measureContrast(sample);
  const sharpness = measureSharpness(sample);
  const light = meanLuma(sample);
  const paper = detectPaper(sample);
  const issues: ReceiptPhotoIssue[] = [];

  if (longEdge < PRECHECK_MIN_LONG_EDGE) {
    issues.push({ code: 'too_small', reason: ISSUE_COPY.too_small });
  }
  if (sharpness < PRECHECK_BLUR_SHARPNESS) {
    issues.push({
      code: 'blurry',
      reason:
        sharpness < PRECHECK_HEAVY_BLUR_SHARPNESS
          ? 'This photo is too blurry to read. Hold still and retake it.'
          : ISSUE_COPY.blurry,
    });
  }
  const darkReceipt = paper != null && paper.mean < PRECHECK_DARK_RECEIPT_MEAN;
  if (light.mean < PRECHECK_DARK_MEAN || darkReceipt) {
    issues.push({ code: 'too_dark', reason: ISSUE_COPY.too_dark });
  }
  if (light.mean > PRECHECK_BRIGHT_MEAN || light.overexposed >= PRECHECK_OVEREXPOSE_FRACTION) {
    issues.push({ code: 'overexposed', reason: ISSUE_COPY.overexposed });
  }
  if (paper && shadowCoverage(sample, paper) >= PRECHECK_SHADOW_TILE_RATIO) {
    issues.push({ code: 'shadow', reason: ISSUE_COPY.shadow });
  }
  if (paper && paperTouchesEdge(sample, paper)) {
    issues.push({ code: 'cropped', reason: ISSUE_COPY.cropped });
  }

  return {
    ok: issues.length === 0,
    skipped: false,
    issues,
    metrics: {
      width: image.width,
      height: image.height,
      longEdge,
      meanLuma: light.mean,
      contrast,
      sharpness,
      paperFraction: paper?.fraction ?? 0,
    },
  };
}

export function skippedReceiptPhotoCheck(): ReceiptPhotoCheck {
  return { ok: true, skipped: true, issues: [], metrics: null };
}

export function receiptPhotoIssueSummary(issues: ReceiptPhotoIssue[]): string {
  if (issues.length === 0) return '';
  return issues.map((issue) => issue.reason).join(' ');
}
