import { expect, type Page } from '@playwright/test';
import { encodeJpeg, type RgbImage } from '../lib/jpegResize';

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

export function syntheticReceiptJpeg(): Buffer {
  return Buffer.from(encodeJpeg(receiptPhoto(640, 960), 88));
}

export function syntheticBlurryJpeg(): Buffer {
  const clean = receiptPhoto(320, 480);
  const data = new Uint8Array(clean.data.length);
  const radius = 6;
  for (let y = 0; y < clean.height; y += 1) {
    for (let x = 0; x < clean.width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = Math.min(clean.width - 1, Math.max(0, x + dx));
          const yy = Math.min(clean.height - 1, Math.max(0, y + dy));
          const o = (yy * clean.width + xx) * 3;
          r += clean.data[o] ?? 0;
          g += clean.data[o + 1] ?? 0;
          b += clean.data[o + 2] ?? 0;
          n += 1;
        }
      }
      const d = (y * clean.width + x) * 3;
      data[d] = Math.round(r / n);
      data[d + 1] = Math.round(g / n);
      data[d + 2] = Math.round(b / n);
    }
  }
  const once = { width: clean.width, height: clean.height, data };
  const again = new Uint8Array(once.data.length);
  for (let y = 0; y < once.height; y += 1) {
    for (let x = 0; x < once.width; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          const xx = Math.min(once.width - 1, Math.max(0, x + dx));
          const yy = Math.min(once.height - 1, Math.max(0, y + dy));
          const o = (yy * once.width + xx) * 3;
          r += once.data[o] ?? 0;
          g += once.data[o + 1] ?? 0;
          b += once.data[o + 2] ?? 0;
          n += 1;
        }
      }
      const d = (y * once.width + x) * 3;
      again[d] = Math.round(r / n);
      again[d + 1] = Math.round(g / n);
      again[d + 2] = Math.round(b / n);
    }
  }
  return Buffer.from(encodeJpeg({ width: once.width, height: once.height, data: again }, 80));
}

export async function armGalleryPicker(page: Page) {
  await page.evaluate(() => {
    const original = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function (event: Event) {
      if (this instanceof HTMLInputElement && this.type === 'file' && event.type === 'click') {
        return true;
      }
      return original.call(this, event);
    };
  });
}

export async function chooseGalleryPhoto(page: Page, file: Buffer = syntheticReceiptJpeg()) {
  await armGalleryPicker(page);
  const fallback = page.getByTestId('scan-gallery-fallback');
  const gallery = page.getByTestId('scan-gallery');
  if (await fallback.isVisible().catch(() => false)) {
    await fallback.click();
  } else {
    await gallery.click();
  }
  const fileInput = page.locator('input[type="file"]');
  await expect(fileInput).toBeAttached();
  await fileInput.setInputFiles({
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: file,
  });
  await expect(page.getByTestId('scan-photo-preview')).toBeVisible();
}

export async function confirmScanPreview(page: Page) {
  const anyway = page.getByTestId('scan-preview-use-anyway');
  if (await anyway.isVisible().catch(() => false)) {
    await anyway.click();
    return;
  }
  await page.getByTestId('scan-preview-continue').click();
}

export async function chooseAndScanGalleryPhoto(page: Page, file?: Buffer) {
  await chooseGalleryPhoto(page, file);
  await confirmScanPreview(page);
}
