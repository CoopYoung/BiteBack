import {
  extractJsonObject,
  imageByteLength,
  isOwnedReceiptPath,
  validateVisionReceipt,
} from '@/lib/scanLogic/scanSchema';
import { scanFallbackMessage } from '@/lib/scanLogic/scanErrors';
import { capForTier, readQuotaCaps, scanAllowedAtBoundary } from '@/lib/scanLogic/quotaCaps';
import { receiptResizeTarget } from '@/lib/receiptImagePrepare';

describe('vision receipt schema', () => {
  it('maps a valid receipt and clamps values', () => {
    const result = validateVisionReceipt({
      isReceipt: true,
      restaurantName: '  Night Owl  ',
      address: '100 Main St, Austin, TX',
      date: '2026-12-28',
      items: [
        { name: 'Burger', quantity: 2, unitPrice: 9 },
        { name: '', quantity: 1, unitPrice: 1 },
      ],
      subtotal: 18,
      tax: 1.5,
      tip: 2,
      total: 21.5,
      currency: 'usd',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.receipt.restaurantName).toBe('Night Owl');
    expect(result.receipt.city).toBe('Austin');
    expect(result.receipt.items).toHaveLength(1);
    expect(result.receipt.items[0]?.price).toBe(18);
    expect(result.receipt.items[0]?.unitPrice).toBe(9);
    expect(result.receipt.currency).toBe('USD');
    expect(result.receipt.date).toBeNull();
  });

  it('rejects a non-receipt and unreadable payload', () => {
    expect(validateVisionReceipt({ isReceipt: false })).toEqual({ ok: false, reason: 'not_receipt' });
    expect(validateVisionReceipt('nope')).toEqual({ ok: false, reason: 'unreadable' });
    expect(validateVisionReceipt({ isReceipt: true })).toEqual({ ok: false, reason: 'not_receipt' });
  });

  it('caps the item count', () => {
    const items = Array.from({ length: 50 }, (_, index) => ({
      name: `Item ${index}`,
      quantity: 1,
      unitPrice: 1,
    }));
    const result = validateVisionReceipt({ restaurantName: 'Cafe', items, total: 50 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.receipt.items).toHaveLength(40);
  });

  it('extracts JSON from a fenced model reply', () => {
    expect(extractJsonObject('```json\n{"total":4}\n```')).toEqual({ total: 4 });
  });

  it('measures base64 size and owned storage paths', () => {
    expect(imageByteLength('aGVsbG8=')).toBe(5);
    expect(isOwnedReceiptPath('user-1/r1/original.jpg', 'user-1')).toBe(true);
    expect(isOwnedReceiptPath('user-2/r1/original.jpg', 'user-1')).toBe(false);
  });
});

describe('scan fallback copy and caps', () => {
  it('uses a premium message only for free diners at the cap', () => {
    expect(scanFallbackMessage('limit', 'free', 10)).toBe(
      "You've used today's 10 free scans. Enter this one by hand, or go premium for more.",
    );
    expect(scanFallbackMessage('limit', 'premium', 100)).toBe(
      "You've used today's 100 scans. Enter this one by hand.",
    );
    expect(scanFallbackMessage('not_receipt')).toBe("This photo isn't a receipt. Enter the details below.");
    expect(scanFallbackMessage('busy')).toContain('Enter the details below');
    expect(scanFallbackMessage('offline')).toContain('Enter the details below');
  });

  it('reads configurable caps and applies the N / N+1 boundary', () => {
    const caps = readQuotaCaps({
      VISION_FREE_DAILY_CAP: '10',
      VISION_PREMIUM_DAILY_CAP: '100',
      VISION_DAILY_GLOBAL_CAP: '2000',
    });
    expect(capForTier('free', caps)).toBe(10);
    expect(capForTier('premium', caps)).toBe(100);
    expect(scanAllowedAtBoundary(9, 10)).toBe(true);
    expect(scanAllowedAtBoundary(10, 10)).toBe(false);
    expect(scanAllowedAtBoundary(99, 100)).toBe(true);
    expect(scanAllowedAtBoundary(100, 100)).toBe(false);
  });

  it('downscales a long edge to 1600', () => {
    expect(receiptResizeTarget(3200, 1600)).toEqual({ width: 1600, height: 800 });
    expect(receiptResizeTarget(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
