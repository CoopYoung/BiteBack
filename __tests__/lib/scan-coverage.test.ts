import { checkScanConsistency, pickBetterScan, scanLineTotal } from '@/lib/scanLogic/scanConsistency';
import { parseReceiptDate, validateVisionReceipt } from '@/lib/scanLogic/scanSchema';
import { runReceiptScanPipeline } from '@/lib/scanLogic/scanPipeline';
import { readScanTimeouts } from '@/lib/scanLogic/scanTimeouts';
import {
  isCondimentPacket,
  isRelevantFood,
  searchUsdaFoodDetailed,
  typicalPortionGrams,
} from '@/lib/scanLogic/usdaLookup';
import { estimateScanCostUsd, usageFromChatResponse } from '@/lib/scanLogic/visionClient';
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
    dateNeedsConfirm: false,
    ...partial,
  };
}

describe('scan coverage for merge checks', () => {
  it('covers line-total fallbacks and better-scan picks', () => {
    expect(scanLineTotal({ price: Number.NaN, quantity: 2, unitPrice: 3 })).toBe(6);
    expect(scanLineTotal({ price: Number.NaN, quantity: 0, unitPrice: 4 })).toBe(4);
    const consistent = checkScanConsistency(receipt());
    const worse = checkScanConsistency(receipt({ items: [{ name: 'Burger', quantity: 1, unitPrice: 1, price: 1 }] }));
    const better = checkScanConsistency(receipt({ items: [{ name: 'Burger', quantity: 1, unitPrice: 6.98, price: 6.98 }] }));
    expect(pickBetterScan({ consistency: worse }, { consistency: consistent }).consistency.flag).toBe('consistent');
    expect(pickBetterScan({ consistency: consistent }, { consistency: worse }).consistency.flag).toBe('consistent');
    expect(pickBetterScan({ consistency: worse }, { consistency: better }).consistency.score).toBe(better.score);
    expect(pickBetterScan({ consistency: better }, { consistency: worse }).consistency.score).toBe(better.score);
    expect(checkScanConsistency(receipt({ subtotal: null, total: null, items: [] })).flag).toBe('unknown');
  });

  it('parses printed dates and money strings', () => {
    expect(parseReceiptDate('Feb 4, 2023')).toBe('2023-02-04');
    expect(parseReceiptDate('not a date')).toBeNull();
    expect(parseReceiptDate('2/31/2023')).toBeNull();
    const parsed = validateVisionReceipt({
      restaurantName: 'Cafe',
      items: [{ name: 'Burger', quantity: '2', unitPrice: '$3.50' }],
      total: '7',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.receipt.items[0]?.price).toBe(7);
  });

  it('covers pipeline failure and timeout env parsing', async () => {
    await expect(runReceiptScanPipeline({}, 'abc', 'image/jpeg')).resolves.toMatchObject({
      ok: false,
      reason: 'unavailable',
    });
    const fetchImpl = jest.fn().mockResolvedValue(new Response('nope', { status: 500 }));
    await expect(
      runReceiptScanPipeline(
        { VISION_API_KEY: 'k', VISION_MODEL: 'grok' },
        'abc',
        'image/jpeg',
        { fetchImpl: fetchImpl as unknown as typeof fetch, retries: 0 },
      ),
    ).resolves.toMatchObject({ ok: false, reason: 'provider' });
    expect(readScanTimeouts({ VISION_TIMEOUT_MS: 'nope', VISION_TOTAL_BUDGET_MS: '10' }).timeoutMs).toBe(20_000);
    expect(readScanTimeouts({ VISION_TIMEOUT_MS: '5000', VISION_TOTAL_BUDGET_MS: '9000' }).totalBudgetMs).toBe(9000);
  });

  it('covers USDA helpers and provider errors', async () => {
    expect(isCondimentPacket('ketchup packet')).toBe(true);
    expect(isRelevantFood('ice', 'Cottage cheese')).toBe(false);
    expect(typicalPortionGrams('large fries')).toBe(115);
    expect(typicalPortionGrams('unknown plate')).toBe(120);
    const timeout = jest.fn().mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await expect(
      searchUsdaFoodDetailed('burger', 'DEMO_KEY', { fetchImpl: timeout as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: false, reason: 'timeout' });
    expect(usageFromChatResponse('not-json')).toEqual({ promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    expect(estimateScanCostUsd('grok-4.5', { promptTokens: 0, completionTokens: 0, totalTokens: 0 })).toBe(0.0006);
  });
});
