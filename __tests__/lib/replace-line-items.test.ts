import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { replaceReceiptLineItems } from '@/lib/api';
import { DEMO_USER_ID, demoCreateDraftReceipt, demoSaveReceipt, resetDemoState } from '@/lib/demo';

beforeEach(() => {
  resetSupabaseMocks();
  resetDemoState();
  delete process.env.EXPO_PUBLIC_DEMO;
});

describe('replaceReceiptLineItems', () => {
  it('sends the full item list in one replace call', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          id: 'li-1',
          receipt_id: 'r1',
          item_name: 'Big Mac',
          price: 5.99,
          quantity: 1,
          calories: 550,
        },
      ],
      error: null,
    });

    const rows = await replaceReceiptLineItems('r1', [
      { item_name: 'Big Mac', price: 5.99, quantity: 1 },
      { item_name: 'Fries', price: 2, quantity: 2, calories: 300 },
    ]);

    expect(mockSupabase.rpc).toHaveBeenCalledWith('replace_receipt_line_items', {
      p_receipt_id: 'r1',
      p_items: [
        expect.objectContaining({
          item_name: 'Big Mac',
          price: 5.99,
          quantity: 1,
          calories: 550,
          protein_g: 25,
        }),
        expect.objectContaining({
          item_name: 'Fries',
          price: 2,
          quantity: 2,
          calories: 300,
        }),
      ],
    });
    expect(rows[0]?.item_name).toBe('Big Mac');
  });

  it('reports a failed item save without dropping the request', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'not allowed' } });

    await expect(replaceReceiptLineItems('r1', [])).rejects.toThrow(
      'Failed to save line items: not allowed'
    );
    expect(mockSupabase.rpc).toHaveBeenCalledWith('replace_receipt_line_items', {
      p_receipt_id: 'r1',
      p_items: [],
    });
  });

  it('replaces items in the sample session without calling Supabase', async () => {
    process.env.EXPO_PUBLIC_DEMO = '1';
    const receiptId = demoCreateDraftReceipt(DEMO_USER_ID);
    demoSaveReceipt(receiptId, DEMO_USER_ID, {
      restaurantName: 'Edited Grill',
      subtotal: 4,
      total: 4,
      totalCalories: 400,
    });

    const rows = await replaceReceiptLineItems(receiptId, [
      { item_name: 'Fries', price: 2, quantity: 1, calories: 300 },
    ]);

    expect(mockSupabase.rpc).not.toHaveBeenCalled();
    expect(rows.map((item) => item.item_name)).toEqual(['Fries']);
  });
});
