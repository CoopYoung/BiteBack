import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { findPossibleDuplicateReceipts, hashReceiptImage, saveReceipt } from '@/lib/api';
import { localDay } from '@/lib/localDay';

jest.mock('@/lib/receiptHash', () => ({
  hashReceiptImage: jest.fn(),
}));

import { hashReceiptImage as hashReceiptImageImpl } from '@/lib/receiptHash';

beforeEach(() => {
  resetSupabaseMocks();
  delete process.env.EXPO_PUBLIC_DEMO;
});

describe('findPossibleDuplicateReceipts', () => {
  it('calls the invoker function with the local day and hash', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          id: 'r1',
          created_at: '2026-12-29T18:00:00.000Z',
          total: '8.00',
          restaurant_name: 'Gallery Grill',
          matched_rule: 'details',
        },
      ],
      error: null,
    });

    await expect(
      findPossibleDuplicateReceipts({
        restaurantName: 'Gallery Grill',
        city: 'Austin',
        total: 8,
        createdAt: '2026-12-29T23:30:00.000Z',
        imageHash: 'ABC123',
        excludeReceiptId: 'draft-1',
      }),
    ).resolves.toEqual([
      {
        id: 'r1',
        created_at: '2026-12-29T18:00:00.000Z',
        total: 8,
        restaurant_name: 'Gallery Grill',
        matched_rule: 'details',
      },
    ]);

    expect(mockSupabase.rpc).toHaveBeenCalledWith('find_possible_duplicate_receipts', {
      p_restaurant: 'Gallery Grill',
      p_city: 'Austin',
      p_total: 8,
      p_day: localDay('2026-12-29T23:30:00.000Z'),
      p_image_hash: 'abc123',
      p_exclude_id: 'draft-1',
    });
  });

  it('passes the helper local day for the scan timestamp', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: [], error: null });
    await findPossibleDuplicateReceipts({
      restaurantName: 'Gallery Grill',
      city: 'Austin',
      total: 8,
      createdAt: '2026-12-30T00:30:00.000Z',
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'find_possible_duplicate_receipts',
      expect.objectContaining({ p_day: localDay('2026-12-30T00:30:00.000Z') }),
    );
  });

  it('uses the reviewed receipt date as the duplicate day', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: [], error: null });
    await findPossibleDuplicateReceipts({
      restaurantName: 'Gallery Grill',
      city: 'Austin',
      total: 8,
      createdAt: '2026-12-29T23:30:00.000Z',
      receiptDate: '2026-12-20',
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'find_possible_duplicate_receipts',
      expect.objectContaining({ p_day: '2026-12-20' }),
    );
  });

  it('returns no rows when the timestamp is not a date', async () => {
    await expect(
      findPossibleDuplicateReceipts({
        restaurantName: 'Gallery Grill',
        total: 8,
        createdAt: 'not-a-date',
      }),
    ).resolves.toEqual([]);
    expect(mockSupabase.rpc).not.toHaveBeenCalled();
  });

  it('throws when the duplicate check fails', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: null,
      error: { message: 'offline' },
    });

    await expect(
      findPossibleDuplicateReceipts({
        restaurantName: 'Gallery Grill',
        total: 8,
        createdAt: '2026-12-29T12:00:00.000Z',
      }),
    ).rejects.toThrow('Failed to check duplicate receipts: offline');
  });
});

describe('hashReceiptImage api wrapper', () => {
  it('loads the hashing helper', async () => {
    (hashReceiptImageImpl as jest.Mock).mockResolvedValue('abc');
    await expect(hashReceiptImage('file:///meal.jpg')).resolves.toBe('abc');
    expect(hashReceiptImageImpl).toHaveBeenCalledWith('file:///meal.jpg');
  });
});

describe('saveReceipt image hash', () => {
  it('writes a normalized image hash when one is provided', async () => {
    const receiptUpdates: Array<Record<string, unknown>> = [];
    mockSupabase.from.mockImplementation(() => ({
      update: (payload: Record<string, unknown>) => {
        receiptUpdates.push(payload);
        return {
          eq: () => ({
            select: () => ({
              single: () => Promise.resolve({ data: { id: 'r1' }, error: null }),
            }),
          }),
        };
      },
    }));

    await saveReceipt('r1', 'user-123', {
      restaurantName: 'Gallery Grill',
      subtotal: 7,
      total: 8,
      totalCalories: 1600,
      imageHash: 'ABCD',
    });

    expect(receiptUpdates[0]?.image_hash).toBe('abcd');
  });
});
