import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchReceiptHistory } from '@/lib/api';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
  __esModule: true,
}));

beforeEach(() => {
  resetSupabaseMocks();
  delete process.env.EXPO_PUBLIC_DEMO;
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

describe('fetchReceiptHistory', () => {
  it('pages the signed-in user without a name filter', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({
      data: [{ id: '1', restaurant_name: 'Taco Bell' }],
      error: null,
    });
    mockSupabase.from.mockReturnValue(builder);

    const results = await fetchReceiptHistory('user-1');

    expect(results[0]?.restaurant_name).toBe('Taco Bell');
    expect(mockSupabase.from).toHaveBeenCalledWith('receipts');
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(builder.ilike).not.toHaveBeenCalled();
    expect(builder.limit).toHaveBeenCalledWith(20);
    expect(builder.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(builder.order).toHaveBeenCalledWith('id', { ascending: false });
  });

  it('matches the restaurant name and strips wildcards', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({
      data: [{ id: '1', restaurant_name: 'Taco Bell' }],
      error: null,
    });
    mockSupabase.from.mockReturnValue(builder);

    await fetchReceiptHistory('user-1', {
      query: ' taco% ',
      limit: 10,
      cursor: { id: 'r20', createdAt: '2026-12-01T00:00:00.000Z', sortValue: 0 },
    });

    expect(builder.ilike).toHaveBeenCalledWith('restaurant_name', '%taco%');
    expect(builder.or).toHaveBeenCalled();
    expect(builder.limit).toHaveBeenCalledWith(10);
  });

  it('orders a best-deal page by calories per dollar, then newest', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: [], error: null });
    mockSupabase.from.mockReturnValue(builder);

    await fetchReceiptHistory('user-1', { sort: 'score' });

    expect(builder.order).toHaveBeenNthCalledWith(1, 'calories_per_dollar', {
      ascending: false,
      nullsFirst: false,
    });
    expect(builder.order).toHaveBeenNthCalledWith(2, 'created_at', { ascending: false });
    expect(builder.order).toHaveBeenNthCalledWith(3, 'id', { ascending: false });
  });

  it('returns the cached page when the read fails', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify([{ id: 'cached', restaurant_name: 'Cached Grill' }]),
    );
    mockSupabase.from.mockImplementation(() => {
      throw new Error('offline');
    });

    const results = await fetchReceiptHistory('user-1', { query: 'Cached' });

    expect(results[0]?.restaurant_name).toBe('Cached Grill');
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(
      'cache:receipt-history:user-1:Cached:newest:20:start',
    );
  });

  it('throws when the query fails and nothing is cached', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: null, error: { message: 'RLS denied' } });
    mockSupabase.from.mockReturnValue(builder);

    await expect(fetchReceiptHistory('user-1')).rejects.toThrow('Failed to fetch receipt history');
  });
});
