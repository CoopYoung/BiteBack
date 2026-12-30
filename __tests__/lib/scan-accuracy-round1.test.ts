import fs from 'node:fs';
import path from 'node:path';
import { decodeJpeg, encodeJpeg, jpegSize, upscaleRgb, type RgbImage } from '@/lib/jpegResize';
import { prepareScanImage, upscaleFactorFor } from '@/lib/scanLogic/scanImagePrep';
import { validateVisionReceipt } from '@/lib/scanLogic/scanSchema';
import {
  normalizeItemName,
  searchUsdaFoodDetailed,
  stripItemModifiers,
} from '@/lib/scanLogic/usdaLookup';

function pattern(width: number, height: number): RgbImage {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const o = (y * width + x) * 3;
      const dark = (x % 16) < 8;
      data[o] = dark ? 30 : 230;
      data[o + 1] = dark ? 30 : 230;
      data[o + 2] = dark ? 30 : 230;
    }
  }
  return { width, height, data };
}

describe('small receipt image upscale', () => {
  it('enlarges photos under 600 px toward 700 px and leaves larger ones alone', () => {
    expect(upscaleFactorFor(348, 348)).toBeCloseTo(700 / 348, 5);
    expect(upscaleFactorFor(1200, 900)).toBe(1);
    expect(upscaleFactorFor(100, 100)).toBe(3);
  });

  it('upscales a small baseline JPEG and keeps a large one unchanged', () => {
    const small = encodeJpeg(pattern(348, 348), 85);
    const smallB64 = Buffer.from(small).toString('base64');
    const prepared = prepareScanImage(smallB64, 'image/jpeg');
    expect(prepared.upscaled).toBe(true);
    const size = jpegSize(new Uint8Array(Buffer.from(prepared.imageBase64, 'base64')));
    expect(size).toEqual({ width: 700, height: 700 });

    const large = encodeJpeg(pattern(800, 640), 85);
    const largeB64 = Buffer.from(large).toString('base64');
    expect(prepareScanImage(largeB64, 'image/jpeg')).toMatchObject({
      imageBase64: largeB64,
      mimeType: 'image/jpeg',
      upscaled: false,
    });
  });

  it('leaves PNG input and undecodable bytes unchanged', () => {
    expect(prepareScanImage('AAAA', 'image/png').upscaled).toBe(false);
    expect(prepareScanImage('AAAA', 'image/jpeg').upscaled).toBe(false);
  });

  it('upscaleRgb keeps flat colors flat', () => {
    const flat: RgbImage = { width: 4, height: 4, data: new Uint8Array(4 * 4 * 3).fill(120) };
    const up = upscaleRgb(flat, 9, 9);
    expect(up.width).toBe(9);
    expect(Array.from(up.data).every((v) => Math.abs(v - 120) <= 1)).toBe(true);
    const decoded = decodeJpeg(encodeJpeg(up, 90));
    expect(decoded?.width).toBe(9);
  });

  it('decodes the bundled fixture', () => {
    const bytes = new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/pillow-64x48.jpg')));
    expect(decodeJpeg(bytes)).not.toBeNull();
  });
});

describe('lane lines and modifiers', () => {
  it('drops a bare LANE line that the model emitted as an item', () => {
    const result = validateVisionReceipt({
      isReceipt: true,
      restaurantName: 'Cafe',
      items: [
        { name: 'LANE', quantity: 1, price: 0 },
        { name: '1 LANE A', quantity: 1, price: 0 },
        { name: 'Taco', quantity: 1, price: 3 },
      ],
      total: 3,
    });
    expect(result.ok && result.receipt.items.map((item) => item.name)).toEqual(['Taco']);
  });

  it('prefers the printed date when the normalized date used the wrong month', () => {
    const result = validateVisionReceipt({
      isReceipt: true,
      restaurantName: 'Whataburger',
      date: '2023-04-24',
      dateAsPrinted: '2/4/2023',
      items: [{ name: 'Taco', quantity: 1, price: 3 }],
      total: 3,
    });
    expect(result.ok && result.receipt.date).toBe('2023-02-04');
  });

  it('strips appended preparation modifiers before nutrition matching', () => {
    expect(stripItemModifiers('SM COKE, EASY ICE')).toBe('SM COKE');
    expect(stripItemModifiers('Burger, No Onion')).toBe('Burger');
    expect(stripItemModifiers('Side Salad')).toBe('Side Salad');
    expect(normalizeItemName('SM COKE, EASY ICE')).toBe('sm coke');
  });

  it('asks USDA for generic foods when the item is a sauce packet', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 5,
              description: 'Salsa, NFS',
              dataType: 'Survey (FNDDS)',
              foodNutrients: [{ nutrientId: 1008, value: 34, unitName: 'kcal' }],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const result = await searchUsdaFoodDetailed('PICANTE PC', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const url = String(fetchImpl.mock.calls[0]?.[0]);
    expect(url).toContain('pageSize=50');
    expect(result.ok && result.match?.kcalPerServing).toBe(3);
  });
});
