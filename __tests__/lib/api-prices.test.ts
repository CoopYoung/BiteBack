import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchPriceOutlookData } from '@/lib/api';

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
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

describe('fetchPriceOutlookData', () => {
  it('loads weekly history and median baselines for the restaurant', async () => {
    const history = createQueryBuilder();
    history._setResponse({
      data: [
        { item_name: 'taco', week_start: '2026-11-30', average_price: '4.50', sample_count: '3' },
      ],
      error: null,
    });
    const medians = createQueryBuilder();
    medians._setResponse({
      data: [
        { item_name: 'taco', average_price: 4.25, median_price: 4, sample_count: 8 },
      ],
      error: null,
    });

    mockSupabase.from.mockImplementation((table: string) => {
      if (table === 'item_price_history') return history;
      if (table === 'item_medians') return medians;
      return createQueryBuilder();
    });

    const result = await fetchPriceOutlookData(' Taco Bell ', 'Austin');

    expect(mockSupabase.from).toHaveBeenCalledWith('item_price_history');
    expect(mockSupabase.from).toHaveBeenCalledWith('item_medians');
    expect(history.eq).toHaveBeenCalledWith('restaurant_key', 'taco bell');
    expect(history.in).toHaveBeenCalledWith('city_key', ['austin', '']);
    expect(history.gte).toHaveBeenCalledWith('week_start', expect.any(String));
    expect(history.order).toHaveBeenCalledWith('week_start', { ascending: false });
    expect(result.history).toEqual([
      { itemName: 'taco', weekStart: '2026-11-30', averagePrice: 4.5, sampleCount: 3 },
    ]);
    expect(result.medians[0]).toMatchObject({
      itemName: 'taco',
      averagePrice: 4.25,
      sampleCount: 8,
    });
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });

  it('returns the cached outlook when the history query fails', async () => {
    const cached = {
      history: [{ itemName: 'taco', weekStart: '2026-11-30', averagePrice: 4, sampleCount: 2 }],
      medians: [],
    };
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(cached));

    const history = createQueryBuilder();
    history._setResponse({ data: null, error: { message: 'relation does not exist' } });
    mockSupabase.from.mockReturnValue(history);

    const result = await fetchPriceOutlookData('Taco Bell');
    expect(result).toEqual(cached);
  });

  it('throws when there is no cache and the query fails', async () => {
    const history = createQueryBuilder();
    history._setResponse({ data: null, error: { message: 'relation does not exist' } });
    mockSupabase.from.mockReturnValue(history);

    await expect(fetchPriceOutlookData('Taco Bell')).rejects.toThrow('Failed to fetch price trends');
  });
});
