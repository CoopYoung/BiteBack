import '../../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../../__mocks__/supabase';
import { saveReceipt } from '@/lib/api';
import {
  addLineItems,
  createDraftReceipt,
  deleteReceipt,
  getReceiptWithItems,
  getUserReceipts,
} from '@/lib/services/receipt';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('createDraftReceipt', () => {
  it('inserts a draft receipt and returns the ID', async () => {
    const mockId = 'receipt-uuid-123';

    // Configure the mock chain to resolve with our data
    const insert = jest.fn();
    const mockBuilder = {
      select: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: { id: mockId },
        error: null,
      }),
    };
    insert.mockReturnValue(mockBuilder);
    mockSupabase.from.mockReturnValue({
      insert,
    } as any);

    const id = await createDraftReceipt('user-123', 'file:///photo.jpg');

    expect(id).toBe(mockId);
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-123',
        image_url: null,
      })
    );
  });

  it('throws on insert error', async () => {
    const mockBuilder = {
      select: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: 'RLS violation' },
      }),
    };
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockReturnValue(mockBuilder),
    } as any);

    await expect(
      createDraftReceipt('user-123', 'file:///photo.jpg')
    ).rejects.toThrow('Failed to create receipt: RLS violation');
  });
});

describe('saveReceipt', () => {
  it('updates receipt with calculated values and leaves city unset', async () => {
    const mockReceipt = {
      id: 'receipt-123',
      restaurant_name: 'Taco Bell',
      total: 12.5,
      total_calories: 1500,
      calories_per_dollar: 120,
      value_score: 120,
    };

    const updateMock = jest.fn().mockReturnValue({
      eq: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({
            data: mockReceipt,
            error: null,
          }),
        }),
      }),
    });

    mockSupabase.from.mockReturnValue({ update: updateMock } as any);

    const result = await saveReceipt('receipt-123', 'user-1', {
      restaurantName: 'Taco Bell',
      subtotal: 11.0,
      total: 12.5,
      totalCalories: 1500,
    });

    expect(result.restaurant_name).toBe('Taco Bell');
    expect(updateMock).toHaveBeenCalled();
    const payload = updateMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.location_city).toBeUndefined();
  });

  it('writes location_city when the caller provides one', async () => {
    const updateMock = jest.fn().mockReturnValue({
      eq: jest.fn().mockReturnValue({
        select: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({
            data: { id: 'receipt-123', restaurant_name: 'Taco Bell' },
            error: null,
          }),
        }),
      }),
    });
    mockSupabase.from.mockReturnValue({ update: updateMock } as any);

    await saveReceipt('receipt-123', 'user-1', {
      restaurantName: 'Taco Bell',
      subtotal: 11,
      total: 12.5,
      totalCalories: 1500,
      locationCity: 'Austin',
    });

    const payload = updateMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(payload.location_city).toBe('Austin');
  });
});

describe('deleteReceipt', () => {
  it('removes a stored photo and then the receipt row', async () => {
    const remove = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.storage.from.mockReturnValue({
      upload: jest.fn(),
      remove,
      createSignedUrl: jest.fn(),
    });
    const deleteEq = jest.fn().mockResolvedValue({ error: null });
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({
            data: { image_url: 'user-1/receipt-123/original.jpg' },
            error: null,
          }),
        }),
      }),
      delete: jest.fn().mockReturnValue({ eq: deleteEq }),
    });

    await expect(deleteReceipt('receipt-123')).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledWith(['user-1/receipt-123/original.jpg']);
    expect(deleteEq).toHaveBeenCalledWith('id', 'receipt-123');
  });

  it('throws on error', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({ data: { image_url: null }, error: null }),
        }),
      }),
      delete: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ error: { message: 'not found' } }),
      }),
    });

    await expect(deleteReceipt('bad-id')).rejects.toThrow('Failed to delete receipt');
  });
});

describe('addLineItems', () => {
  it('inserts items with nutrition when the mock database knows them', async () => {
    const select = jest.fn().mockResolvedValue({
      data: [{ id: 'line-1', item_name: 'taco', calories: 170 }],
      error: null,
    });
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockReturnValue({ select }),
    } as never);

    const rows = await addLineItems('receipt-1', [
      { item_name: 'taco', price: 2.5, quantity: 2 },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.calories).toBe(170);
  });

  it('throws when the insert fails', async () => {
    mockSupabase.from.mockReturnValue({
      insert: jest.fn().mockReturnValue({
        select: jest.fn().mockResolvedValue({
          data: null,
          error: { message: 'RLS' },
        }),
      }),
    } as never);

    await expect(
      addLineItems('receipt-1', [{ item_name: 'mystery stew', price: 4, quantity: 1 }])
    ).rejects.toThrow('Failed to add line items: RLS');
  });
});

describe('getReceiptWithItems', () => {
  it('returns null when the receipt cannot be loaded', async () => {
    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          single: jest.fn().mockResolvedValue({ data: null, error: { message: 'missing' } }),
        }),
      }),
    } as never);

    await expect(getReceiptWithItems('missing')).resolves.toBeNull();
  });
});

describe('getUserReceipts', () => {
  it('fetches paginated receipts for a user', async () => {
    const mockReceipts = [
      { id: '1', restaurant_name: 'McDonalds' },
      { id: '2', restaurant_name: 'Wendys' },
    ];

    const rangeMock = jest.fn().mockResolvedValue({
      data: mockReceipts,
      error: null,
    });

    mockSupabase.from.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            range: rangeMock,
          }),
        }),
      }),
    } as any);

    const results = await getUserReceipts('user-123', { limit: 10, offset: 0 });

    expect(results).toHaveLength(2);
    expect(results[0].restaurant_name).toBe('McDonalds');
  });
});
