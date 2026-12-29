import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchWeekInReview } from '@/lib/api';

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

describe('fetchWeekInReview', () => {
  it('loads scored receipts from the last 7 days and summarizes them', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({
      data: [
        {
          id: 'grill',
          restaurant_name: 'Gallery Grill',
          total: '8.00',
          total_calories: 1600,
          calories_per_dollar: 200,
          created_at: '2026-12-17T00:00:00.000Z',
        },
      ],
      error: null,
    });
    mockSupabase.from.mockReturnValue(builder);

    const week = await fetchWeekInReview('user-1');

    expect(week.spent).toBe(8);
    expect(week.caloriesPerDollar).toBe(200);
    expect(week.bestMeal?.restaurantName).toBe('Gallery Grill');
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(builder.gt).toHaveBeenCalledWith('total', 0);
    const since = builder.gte.mock.calls.find((call) => call[0] === 'created_at')?.[1] as string;
    const start = new Date(since);
    expect(start.getHours()).toBe(0);
    expect(start.getMinutes()).toBe(0);
    const today = new Date();
    const expected = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    expect(start.getTime()).toBe(expected.getTime());
  });

  it('returns the cached summary when the read fails', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify({
        spent: 8,
        caloriesPerDollar: 200,
        receiptCount: 1,
        bestMeal: { id: 'grill', restaurantName: 'Gallery Grill', caloriesPerDollar: 200 },
      }),
    );
    mockSupabase.from.mockImplementation(() => {
      throw new Error('offline');
    });

    const week = await fetchWeekInReview('user-1');
    expect(week.bestMeal?.restaurantName).toBe('Gallery Grill');
    expect(AsyncStorage.getItem).toHaveBeenCalledWith('cache:week-review:user-1');
  });
});
