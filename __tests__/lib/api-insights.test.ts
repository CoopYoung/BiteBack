import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchMyMonthlyInsights, setMyMonthlyBudget } from '@/lib/api';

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

describe('fetchMyMonthlyInsights', () => {
  it('asks the owner-only RPC for the requested month', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: {
        month: '2026-12-01',
        time_zone: 'America/Chicago',
        budget: '200.00',
        spent: '30.00',
        projected_spend: '93.00',
        days_elapsed: 10,
        days_in_month: 31,
        receipt_count: 2,
        avg_calories_per_dollar: '80',
        avg_bitter_scale: '60',
        saved_vs_median: '1.50',
        top_meals: [
          {
            id: 'r1',
            restaurant_name: 'Burger',
            calories_per_dollar: 180,
            total: 10,
          },
        ],
      },
      error: null,
    });

    const insights = await fetchMyMonthlyInsights('user-1', '2026-12-01');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_my_monthly_insights', {
      p_month: '2026-12-01',
    });
    expect(insights.spent).toBe(30);
    expect(insights.budget).toBe(200);
    expect(insights.topMeals[0]?.restaurantName).toBe('Burger');
  });

  it('drops poor-value meals from the best-value list', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: {
        month: '2026-12-01',
        time_zone: 'UTC',
        budget: null,
        spent: '23.00',
        projected_spend: '23.00',
        days_elapsed: 31,
        days_in_month: 31,
        receipt_count: 2,
        avg_calories_per_dollar: '80',
        avg_bitter_scale: '60',
        saved_vs_median: '0',
        top_meals: [
          { id: 'r1', restaurant_name: 'Burger', calories_per_dollar: 180, total: 10 },
          { id: 'r2', restaurant_name: 'Sample Salad', calories_per_dollar: 30, total: 13 },
        ],
      },
      error: null,
    });

    const insights = await fetchMyMonthlyInsights('user-1', '2026-12-01');
    expect(insights.topMeals.map((meal) => meal.restaurantName)).toEqual(['Burger']);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      'cache:monthly-insights:user-1:2026-12-01',
      expect.any(String),
    );
  });
});

describe('setMyMonthlyBudget', () => {
  it('saves through the owner RPC and rejects a zero amount', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: 150, error: null });
    await expect(setMyMonthlyBudget('user-1', 150)).resolves.toBe(150);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('set_my_monthly_budget', { p_amount: 150 });
    await expect(setMyMonthlyBudget('user-1', 0)).rejects.toThrow(/greater than 0/);
  });
});
