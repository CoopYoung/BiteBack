import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { lookupNutritionItems, scanReceiptImage } from '@/lib/api/scan';

describe('scan API wrappers', () => {
  beforeEach(() => {
    resetSupabaseMocks();
  });

  it('invokes scan-receipt with a storage path the caller owns', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        restaurantName: 'Path Grill',
        city: 'Austin',
        date: '2026-12-28',
        items: [{ name: 'Taco', price: 3, quantity: 1, calories: null }],
        subtotal: 3,
        tax: 0,
        tip: 0,
        total: 3,
        rawText: '',
        status: 'ok',
        message: 'Check the scanned values before saving. You can edit every field.',
      },
      error: null,
    });

    await expect(
      scanReceiptImage({
        imageUri: 'file://receipt.jpg',
        imagePath: 'user-1/receipt-1/original.jpg',
      }),
    ).resolves.toEqual(expect.objectContaining({ restaurantName: 'Path Grill', status: 'ok' }));
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('scan-receipt', {
      body: { imagePath: 'user-1/receipt-1/original.jpg' },
    });
  });

  it('falls back to manual entry when the function is missing', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: { message: 'Failed to send a request to the Edge Function' },
    });
    await expect(
      scanReceiptImage({
        imageUri: 'data:image/jpeg;base64,AAAA',
        imagePath: null,
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        status: 'unconfigured',
        message: 'Receipt reading is not set up yet. Enter the details yourself.',
      }),
    );
  });

  it('invokes nutrition-lookup and maps estimated calories', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: {
        items: [
          {
            name: 'taco',
            calories: 170,
            description: 'Taco, NFS',
            fdcId: 22,
            confidence: 'high',
            estimated: true,
          },
        ],
      },
      error: null,
    });
    const result = await lookupNutritionItems([{ name: 'taco', quantity: 1 }]);
    expect(result.get('taco')).toEqual(
      expect.objectContaining({ calories: 170, fdcId: 22, estimated: true }),
    );
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('nutrition-lookup', {
      body: { items: [{ name: 'taco', quantity: 1 }] },
    });
  });
});
