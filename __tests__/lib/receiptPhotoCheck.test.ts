import { encodeJpeg, type RgbImage } from '@/lib/jpegResize';
import {
  PRECHECK_MIN_LONG_EDGE,
  checkReceiptPhotoRgb,
} from '@/lib/receiptPhotoCheck';
import { cropReceiptRgb, detectReceiptCropBounds, rotateReceiptRgb } from '@/lib/receiptPhotoEdit';
import { inspectReceiptPhotoUri, rgbToJpegDataUri } from '@/lib/receiptPhotoLoad';

function receiptPhoto(width: number, height: number, shade = 236): RgbImage {
  const data = new Uint8Array(width * height * 3);
  const marginX = Math.round(width * 0.12);
  const marginY = Math.round(height * 0.08);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 3;
      const onPaper = x >= marginX && x < width - marginX && y >= marginY && y < height - marginY;
      if (!onPaper) {
        data[o] = 36;
        data[o + 1] = 36;
        data[o + 2] = 38;
        continue;
      }
      const ink = y % 28 < 5 && x > marginX + 16 && x < width - marginX - 16;
      const value = ink ? 28 : shade;
      data[o] = value;
      data[o + 1] = value;
      data[o + 2] = ink ? 30 : Math.min(255, value + 4);
    }
  }
  return { width, height, data };
}

function mapRgb(image: RgbImage, map: (value: number, x: number, y: number) => number): RgbImage {
  const data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const o = (y * image.width + x) * 3;
      data[o] = map(image.data[o] ?? 0, x, y);
      data[o + 1] = map(image.data[o + 1] ?? 0, x, y);
      data[o + 2] = map(image.data[o + 2] ?? 0, x, y);
    }
  }
  return { width: image.width, height: image.height, data };
}

function boxBlur(image: RgbImage, radius: number): RgbImage {
  const data = new Uint8Array(image.data.length);
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = Math.min(image.width - 1, Math.max(0, x + dx));
          const yy = Math.min(image.height - 1, Math.max(0, y + dy));
          const o = (yy * image.width + xx) * 3;
          r += image.data[o] ?? 0;
          g += image.data[o + 1] ?? 0;
          b += image.data[o + 2] ?? 0;
          n += 1;
        }
      }
      const d = (y * image.width + x) * 3;
      data[d] = Math.round(r / n);
      data[d + 1] = Math.round(g / n);
      data[d + 2] = Math.round(b / n);
    }
  }
  return { width: image.width, height: image.height, data };
}

function downscaleNearest(image: RgbImage, longEdge: number): RgbImage {
  const scale = longEdge / Math.max(image.width, image.height);
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sx = Math.min(image.width - 1, Math.round(x / scale));
      const sy = Math.min(image.height - 1, Math.round(y / scale));
      const src = (sy * image.width + sx) * 3;
      const dst = (y * width + x) * 3;
      data[dst] = image.data[src] ?? 0;
      data[dst + 1] = image.data[src + 1] ?? 0;
      data[dst + 2] = image.data[src + 2] ?? 0;
    }
  }
  return { width, height, data };
}

describe('receipt photo pre-check', () => {
  const clean = receiptPhoto(320, 480);

  it('lets a sharp, well-lit receipt through', () => {
    const result = checkReceiptPhotoRgb(clean);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.metrics?.longEdge).toBe(480);
  });

  it('lets a faded receipt through, matching the degradation table', () => {
    const faded = mapRgb(clean, (value) => 168 + Math.round((value / 255) * 28));
    const result = checkReceiptPhotoRgb(faded);
    expect(result.issues.map((issue) => issue.code)).not.toContain('too_dark');
    expect(result.issues.map((issue) => issue.code)).not.toContain('overexposed');
    expect(result.ok).toBe(true);
  });

  it('warns when the long edge is as small as the down300 set', () => {
    const tiny = downscaleNearest(clean, 300);
    const result = checkReceiptPhotoRgb(tiny);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'too_small')).toBe(true);
    expect(result.metrics?.longEdge).toBeLessThan(PRECHECK_MIN_LONG_EDGE);
  });

  it('warns on heavy blur like the blur2 set', () => {
    const blurred = boxBlur(boxBlur(receiptPhoto(240, 360), 5), 5);
    const result = checkReceiptPhotoRgb(blurred);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'blurry')).toBe(true);
  });

  it('warns when the photo is too dark', () => {
    const dark = mapRgb(clean, (value) => Math.round(value * 0.18));
    const result = checkReceiptPhotoRgb(dark);
    expect(result.issues.some((issue) => issue.code === 'too_dark')).toBe(true);
  });

  it('warns when the photo is washed out', () => {
    const bright = mapRgb(clean, (value) => Math.min(255, 210 + Math.round(value * 0.2)));
    const result = checkReceiptPhotoRgb(bright);
    expect(result.issues.some((issue) => issue.code === 'overexposed')).toBe(true);
  });

  it('warns when a shadow covers part of the receipt', () => {
    const shadowed = mapRgb(clean, (value, _x, y) => (y > 200 ? Math.round(value * 0.22) : value));
    const result = checkReceiptPhotoRgb(shadowed);
    expect(result.metrics?.paperFraction ?? 0).toBeGreaterThan(0.18);
    if (!result.issues.some((issue) => issue.code === 'shadow' || issue.code === 'too_dark')) {
      throw new Error(JSON.stringify(result));
    }
  });

  it('does not warn as cropped when the receipt paper runs to the photo edge', () => {
    // Close, readable shots routinely fill the frame, so edge contact alone
    // must not ask the diner to retake.
    const cropped = receiptPhoto(320, 480);
    const data = cropped.data;
    for (let y = 0; y < cropped.height; y += 1) {
      for (let x = 0; x < cropped.width; x += 1) {
        const o = (y * cropped.width + x) * 3;
        const ink = y % 28 < 5 && x > 20 && x < cropped.width - 20;
        const value = ink ? 28 : 236;
        data[o] = value;
        data[o + 1] = value;
        data[o + 2] = value;
      }
    }
    const result = checkReceiptPhotoRgb(cropped);
    expect(result.issues.map((issue) => issue.code)).not.toContain('cropped');
  });

  it('lets a sharp 348 px receipt through, like the owner Whataburger photo', () => {
    const small = downscaleNearest(clean, 348);
    const result = checkReceiptPhotoRgb(small);
    expect(result.metrics?.longEdge).toBe(348);
    expect(result.issues.map((issue) => issue.code)).not.toContain('too_small');
  });

  it('does not call a bright, sharp receipt washed out', () => {
    // White paper on a light background: bright overall, but the text is sharp.
    // Paper fills the whole frame, as in close scans of white receipts.
    const full = receiptPhoto(320, 480, 250);
    const data = new Uint8Array(full.data.length);
    for (let y = 0; y < full.height; y += 1) {
      for (let x = 0; x < full.width; x += 1) {
        const o = (y * full.width + x) * 3;
        const ink = y % 28 < 5 && x > 24 && x < full.width - 24;
        const value = ink ? 30 : 252;
        data[o] = value;
        data[o + 1] = value;
        data[o + 2] = value;
      }
    }
    const result = checkReceiptPhotoRgb({ width: full.width, height: full.height, data });
    expect(result.metrics?.contrast ?? 0).toBeGreaterThanOrEqual(0.3);
    expect(result.issues.map((issue) => issue.code)).not.toContain('overexposed');
  });

  it('rotates and crops a synthetic receipt without a third-party photo', () => {
    const rotated = rotateReceiptRgb(clean, 1);
    expect(rotated.width).toBe(clean.height);
    expect(rotated.height).toBe(clean.width);
    const bounds = detectReceiptCropBounds(clean);
    expect(bounds).not.toBeNull();
    if (!bounds) return;
    const cropped = cropReceiptRgb(clean, bounds);
    expect(cropped.width).toBeLessThan(clean.width);
    expect(checkReceiptPhotoRgb(clean).ok).toBe(true);
  });

  it('inspects a generated JPEG data URI and skips an unreadable file', async () => {
    const uri = rgbToJpegDataUri(clean, 90);
    const checked = await inspectReceiptPhotoUri(uri);
    expect(checked.skipped).toBe(false);
    expect(checked.metrics?.width).toBe(320);
    await expect(inspectReceiptPhotoUri('file:///missing-receipt.jpg')).resolves.toMatchObject({
      ok: true,
      skipped: true,
    });
    expect(encodeJpeg(clean, 80).byteLength).toBeGreaterThan(100);
  });
});
