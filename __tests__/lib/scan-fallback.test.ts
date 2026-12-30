import '../__mocks__/supabase-module-mock';
import { mockSupabase } from '../__mocks__/supabase';
import { scanReceiptPhoto } from '@/lib/api/scan';
import { resetConnectivityForTests, recordNetworkFailure } from '@/lib/connectivity';

jest.mock('@/lib/demo', () => ({
  isDemoMode: () => false,
  demoFetchScanQuota: jest.fn(),
  demoScanReceipt: jest.fn(),
}));

describe('scan fallbacks', () => {
  beforeEach(() => {
    resetConnectivityForTests();
    mockSupabase.functions.invoke.mockReset();
  });

  it('falls back when the function is not deployed', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: { message: 'Function not found' },
    });
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.scanError).toBe('unavailable');
    expect(parsed.scanMessage).toBe('This receipt could not be read. Enter the details below.');
    expect(parsed.restaurantName).toBe('');
  });

  it('falls back on a daily limit and keeps the free-tier premium hint', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        ok: false,
        error: 'limit',
        quota: { scans_used: 10, scans_remaining: 0, daily_cap: 10, tier: 'free' },
      },
      error: null,
    });
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.scanError).toBe('limit');
    expect(parsed.scanMessage).toBe(
      "You've used today's 10 free scans. Enter this one by hand, or go premium for more.",
    );
  });

  it('falls back for a premium diner without the upgrade hint', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        ok: false,
        error: 'limit',
        quota: { scans_used: 100, scans_remaining: 0, daily_cap: 100, tier: 'premium' },
      },
      error: null,
    });
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.scanError).toBe('limit');
    expect(parsed.scanMessage).toBe("You've used today's 100 scans. Enter this one by hand.");
  });

  it('falls back when scan is busy, times out, or the photo is not a receipt', async () => {
    for (const error of ['busy', 'timeout', 'not_receipt', 'unreadable', 'provider'] as const) {
      mockSupabase.functions.invoke.mockResolvedValueOnce({
        data: { ok: false, error },
        error: null,
      });
      const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
      expect(parsed.scanError).toBe(error);
      expect(parsed.items).toEqual([]);
    }
  });

  it('falls back offline without calling the function', async () => {
    recordNetworkFailure(new TypeError('Failed to fetch'));
    recordNetworkFailure(new TypeError('Failed to fetch'));
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.scanError).toBe('offline');
    expect(mockSupabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('maps a successful scan into the review shape', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        ok: true,
        receipt: {
          restaurantName: 'Sample Grill',
          city: 'Austin',
          date: '2026-12-28',
          items: [{ name: 'Demo Burger', price: 9, quantity: 1, calories: null }],
          subtotal: 9,
          tax: 1,
          tip: 0,
          total: 10,
        },
        quota: { scansUsed: 1, scansRemaining: 9, dailyCap: 10, tier: 'free' },
      },
      error: null,
    });
    const parsed = await scanReceiptPhoto({
      imageUri: 'file://receipt.jpg',
      imagePath: 'user-1/r1/original.jpg',
      imageHash: 'abc12345',
    });
    expect(parsed.restaurantName).toBe('Sample Grill');
    expect(parsed.items[0]?.name).toBe('Demo Burger');
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith(
      'scan-receipt',
      expect.objectContaining({
        body: expect.objectContaining({ imagePath: 'user-1/r1/original.jpg', imageHash: 'abc12345' }),
      }),
    );
  });

  it('drops a LANE Ave line that a live scan response still included', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        ok: true,
        receipt: {
          restaurantName: 'WHATABURGER',
          city: 'Callaway',
          date: '2023-02-04',
          items: [
            { name: 'LANE Ave', price: 7.58, quantity: 1, calories: null },
            { name: 'SM COKE, EASY ICE', price: 2.19, quantity: 1, calories: null },
          ],
          subtotal: 9.77,
          tax: 0.68,
          total: 10.45,
        },
      },
      error: null,
    });
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.items.map((item) => item.name)).toEqual(['SM COKE, EASY ICE']);
  });

  it('keeps Tender Chicken from a live scan response', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        ok: true,
        receipt: {
          restaurantName: 'Cafe',
          city: 'Austin',
          date: '2026-12-28',
          items: [
            { name: 'Tender Chicken', price: 8, quantity: 1, calories: null },
            { name: 'Cash 50.00', price: 50, quantity: 1, calories: null },
          ],
          total: 8,
        },
      },
      error: null,
    });
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.items.map((item) => item.name)).toEqual(['Tender Chicken']);
  });

  it('passes through a date that needs confirmation', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        ok: true,
        receipt: {
          restaurantName: 'WHATABURGER',
          city: 'Callaway',
          date: '2023-02-04',
          dateNeedsConfirm: true,
          items: [{ name: 'Taco', price: 3, quantity: 1, calories: null }],
          total: 3,
        },
      },
      error: null,
    });
    const parsed = await scanReceiptPhoto({ imageUri: 'data:image/jpeg;base64,abc' });
    expect(parsed.dateNeedsConfirm).toBe(true);
  });
});
