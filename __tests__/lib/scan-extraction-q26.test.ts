import { assessExtractionConfidence } from '@/lib/scanLogic/scanConfidence';
import { checkScanConsistency } from '@/lib/scanLogic/scanConsistency';
import { prepareScanImage } from '@/lib/scanLogic/scanImagePrep';
import { inferDayFirstDate, parseReceiptDate, validateVisionReceipt } from '@/lib/scanLogic/scanSchema';
import { runReceiptScanPipeline } from '@/lib/scanLogic/scanPipeline';
import { isRelevantFood, searchUsdaFood } from '@/lib/scanLogic/usdaLookup';
import { encodeJpeg, type RgbImage } from '@/lib/jpegResize';
import type { ValidatedScan } from '@/lib/scanLogic/scanSchema';

function receipt(partial: Partial<ValidatedScan> = {}): ValidatedScan {
  return {
    restaurantName: 'Cafe',
    address: '',
    city: 'Austin',
    state: null,
    postalCode: null,
    date: null,
    items: [{ name: 'Burger', quantity: 1, unitPrice: 7, price: 7 }],
    subtotal: 7,
    tax: 1,
    tip: 0,
    total: 8,
    currency: 'USD',
    discount: null,
    taxIncluded: false,
    ...partial,
  };
}

function fadedReceipt(width: number, height: number): RgbImage {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    const shade = 170 + (i % 18);
    data[i * 3] = shade;
    data[i * 3 + 1] = shade;
    data[i * 3 + 2] = shade;
  }
  return { width, height, data };
}

function chatResponse(payload: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(payload) } }],
      usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('receipt line classification', () => {
  it('keeps free picante packets and attaches sauces and modifiers', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Taco Bell',
      items: [
        { name: 'Crunchwrap', quantity: 1, price: 4.99 },
        { name: 'Hot Sauce', quantity: 3, price: 0 },
        { name: 'Easy Ice', quantity: 1, price: 0 },
        { name: '5 Picante PC', quantity: 5, price: 0 },
      ],
      subtotal: 4.99,
      tax: 0.4,
      total: 5.39,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.receipt.items.map((item) => item.name)).toEqual([
      'Crunchwrap, Hot Sauce, Easy Ice',
      '5 Picante PC',
    ]);
  });

  it('drops discounts, comps, payments, deposits, and keeps the discount amount', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Subway',
      items: [
        { name: 'Footlong', quantity: 1, price: 12.5 },
        { name: 'MOB-DrDsh40%Off3PDItm', quantity: 1, price: -10.12 },
        { name: 'VISA Card', quantity: 1, price: 19.9 },
        { name: 'Bierkasten 20er', quantity: 1, price: 3.1 },
        { name: 'ZWS', quantity: 1, price: 12.5 },
      ],
      subtotal: 2.38,
      total: 2.38,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.receipt.items.map((item) => item.name)).toEqual(['Footlong']);
    expect(parsed.receipt.items[0]?.price).toBe(12.5);
    expect(parsed.receipt.discount).toBe(10.12);
  });

  it('keeps a receipt-level discount that does not match one item', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Cafe',
      items: [
        { name: 'Pasta', quantity: 1, price: 16 },
        { name: 'Salad', quantity: 1, price: 9 },
        { name: 'Discount', quantity: 1, price: -5 },
      ],
      subtotal: 20,
      total: 20,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.receipt.items).toHaveLength(2);
    expect(parsed.receipt.discount).toBe(5);
    expect(checkScanConsistency(parsed.receipt).flag).toBe('consistent');
  });

  it('does not strip a pack size such as 10 pc from an item name', () => {
    const parsed = validateVisionReceipt({
      restaurantName: "Wendy's",
      items: [{ name: '2 10 pc Spicy Nuggets', quantity: 2, price: 6.5 }],
      total: 6.5,
    });
    expect(parsed.ok && parsed.receipt.items[0]?.name).toBe('10 pc Spicy Nuggets');
  });
});

describe('dates and totals', () => {
  it('returns null when the printed date is explicitly missing', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Barbagallo',
      date: '2010-09-27',
      dateAsPrinted: null,
      items: [{ name: 'Pasta', quantity: 1, price: 12 }],
      total: 12,
    });
    expect(parsed.ok && parsed.receipt.date).toBeNull();
  });

  it('reads a day-first European date', () => {
    expect(parseReceiptDate('3-4-2019', { dayFirst: true })).toBe('2019-04-03');
    expect(parseReceiptDate('3-4-2019')).toBe('2019-03-04');
    expect(inferDayFirstDate({ currency: 'EUR' })).toBe(true);
    const parsed = validateVisionReceipt({
      restaurantName: "Domino's",
      currency: 'EUR',
      date: '2019-03-04',
      dateAsPrinted: '3-4-2019',
      items: [{ name: 'Pizza', quantity: 1, price: 10 }],
      total: 10,
    });
    expect(parsed.ok && parsed.receipt.date).toBe('2019-04-03');
  });

  it('does not let a US parse of a day-first printed date override a correct ISO date', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Cafe',
      currency: 'EUR',
      address: '12 Rue Example, Paris, France',
      date: '2023-02-04',
      dateAsPrinted: '4/2/2023',
      items: [{ name: 'Coffee', quantity: 1, price: 3 }],
      total: 3,
    });
    expect(parsed.ok && parsed.receipt.date).toBe('2023-02-04');
  });

  it('parses a day-first printed date even when the model normalized it as month-first', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Cafe',
      currency: 'EUR',
      date: '2023-04-02',
      dateAsPrinted: '4/2/2023',
      items: [{ name: 'Coffee', quantity: 1, price: 3 }],
      total: 3,
    });
    expect(parsed.ok && parsed.receipt.date).toBe('2023-02-04');
  });

  it('keeps a correctly normalized day-first date when locale is missing', () => {
    const parsed = validateVisionReceipt({
      restaurantName: 'Cafe',
      date: '2023-02-04',
      dateAsPrinted: '4/2/2023',
      items: [{ name: 'Coffee', quantity: 1, price: 3 }],
      total: 3,
    });
    expect(parsed.ok && parsed.receipt.date).toBe('2023-02-04');
  });
});

describe('international consistency', () => {
  it('accepts a tax-inclusive receipt whose tax is already in the total', () => {
    const result = checkScanConsistency(
      receipt({
        items: [{ name: 'Coffee', quantity: 1, unitPrice: 4.5, price: 4.5 }],
        subtotal: 4.5,
        tax: 0.4,
        tip: 0,
        total: 4.5,
        currency: 'EUR',
        taxIncluded: true,
      }),
    );
    expect(result.flag).toBe('consistent');
    expect(result.retryRecommended).toBe(false);
  });

  it('accepts a handwritten tip that is not in the printed total', () => {
    const result = checkScanConsistency(
      receipt({
        items: [{ name: 'Burger', quantity: 1, unitPrice: 20, price: 20 }],
        subtotal: 20,
        tax: 1.6,
        tip: 4,
        total: 21.6,
      }),
    );
    expect(result.flag).toBe('consistent');
  });

  it('still flags a real arithmetic miss and a price-column shift', () => {
    expect(
      checkScanConsistency(
        receipt({
          items: [{ name: 'Burger', quantity: 1, unitPrice: 2, price: 2 }],
          subtotal: 9.77,
          tax: 0.68,
          total: 10.45,
        }),
      ).flag,
    ).toBe('inconsistent');

    const shifted = checkScanConsistency(
      receipt({
        items: [
          { name: 'Combo', quantity: 1, unitPrice: 11.45, price: 11.45 },
          { name: 'Burger', quantity: 1, unitPrice: 47.4, price: 47.4 },
          { name: 'Drink', quantity: 1, unitPrice: 2.37, price: 2.37 },
        ],
        subtotal: 47.4,
        tax: 2.37,
        total: 49.77,
      }),
    );
    expect(shifted.columnShift).toBe(true);
    expect(shifted.flag).toBe('inconsistent');
  });
});

describe('retry budget and confidence', () => {
  it('does not retry a tax-inclusive first read', async () => {
    const fetchImpl = jest.fn().mockResolvedValueOnce(
      chatResponse({
        restaurantName: 'Starbucks',
        currency: 'EUR',
        taxIncluded: true,
        items: [{ name: 'Latte', quantity: 1, price: 4.5 }],
        subtotal: 4.5,
        tax: 0.4,
        total: 4.5,
      }),
    );
    const result = await runReceiptScanPipeline(
      { VISION_API_KEY: 'k', VISION_MODEL: 'grok', VISION_FALLBACK_MODEL: 'grok-4.5' },
      'abc',
      'image/jpeg',
      { fetchImpl: fetchImpl as unknown as typeof fetch, retries: 0 },
    );
    expect(result.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('warns when extraction confidence is low', () => {
    const assessment = assessExtractionConfidence(
      checkScanConsistency(receipt({ items: [{ name: 'Burger', quantity: 1, unitPrice: 1, price: 1 }] })),
      { contrast: 0.2, sharpness: 4, longEdge: 800, rotated: false, deskewed: false, enhanced: true, poor: true },
    );
    expect(assessment.confidence).toBe('low');
    expect(assessment.warning).toMatch(/retake the photo/i);
    expect(assessment.retakeRecommended).toBe(true);
  });
});

describe('faded photo prep', () => {
  it('stretches a low-contrast JPEG and records poor quality', () => {
    const faded = encodeJpeg(fadedReceipt(640, 800), 80);
    const prepared = prepareScanImage(Buffer.from(faded).toString('base64'), 'image/jpeg');
    expect(prepared.quality?.enhanced).toBe(true);
    expect(prepared.imageBase64).not.toBe(Buffer.from(faded).toString('base64'));
  });
});

describe('implausible nutrition matches', () => {
  it('rejects Combo to pretzel snacks and ranch sauce to a chicken wrap', async () => {
    expect(isRelevantFood('Combo', 'COMBOS Snacks Cheddar Cheese Pretzel')).toBe(false);
    expect(isRelevantFood('Ranch Dipping Sauce', 'Crispy chicken ranch wrap')).toBe(false);

    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 77,
              description: 'Crispy chicken ranch wrap',
              dataType: 'Branded',
              foodNutrients: [{ nutrientId: 1008, value: 330, unitName: 'kcal' }],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    await expect(
      searchUsdaFood('Ranch Dipping Sauce', 'DEMO_KEY', { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).resolves.toBeNull();
  });
});
