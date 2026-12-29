import fs from 'node:fs';
import path from 'node:path';
import {
  decodeJpeg,
  downscaleRgb,
  encodeJpeg,
  jpegSize,
  type RgbImage,
} from '@/lib/jpegResize';
import { receiptResizeTarget } from '@/lib/receiptImagePrepare';

function pattern(width: number, height: number): RgbImage {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 3;
      const stripe = Math.floor(x / 40) % 2 === 0 && Math.floor(y / 25) % 3 === 0;
      data[o] = stripe ? 20 : 235;
      data[o + 1] = stripe ? 20 : Math.round((y / height) * 200) + 30;
      data[o + 2] = stripe ? 20 : 225;
    }
  }
  return { width, height, data };
}

function meanAbsDiff(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

describe('native receipt JPEG resize', () => {
  it('round-trips a baseline JPEG it encodes', () => {
    const source = pattern(320, 200);
    const encoded = encodeJpeg(source, 85);
    expect(jpegSize(encoded)).toEqual({ width: 320, height: 200 });
    const decoded = decodeJpeg(encoded);
    expect(decoded?.width).toBe(320);
    expect(decoded?.height).toBe(200);
    expect(meanAbsDiff(decoded!.data, source.data)).toBeLessThan(6);
  });

  it('decodes a JPEG written by Pillow and downscales the long edge to 1600', () => {
    // 64x48 baseline JPEG produced by Pillow (quality 90, 4:2:0).
    const pillow = Buffer.from(
      fs.readFileSync(path.join(__dirname, 'fixtures', 'pillow-64x48.jpg')),
    );
    const decoded = decodeJpeg(new Uint8Array(pillow));
    expect(decoded?.width).toBe(64);
    expect(decoded?.height).toBe(48);

    const big = decodeJpeg(encodeJpeg(pattern(2400, 1200), 90))!;
    const target = receiptResizeTarget(big.width, big.height);
    expect(target).toEqual({ width: 1600, height: 800 });
    const small = downscaleRgb(big, target.width, target.height);
    const out = encodeJpeg(small, 70);
    expect(jpegSize(out)).toEqual({ width: 1600, height: 800 });
    expect(decodeJpeg(out)?.width).toBe(1600);
  });

  it('returns null for data that is not a JPEG', () => {
    expect(decodeJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
    expect(jpegSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
