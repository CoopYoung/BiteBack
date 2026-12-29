import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchBestMeals } from '@/lib/api';
import { DEMO_USER_ID, resetDemoState } from '@/lib/demo';

beforeEach(() => {
  resetSupabaseMocks();
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

function mockBestMealQuery(response: { data: unknown; error: { message: string } | null }) {
  const limit = jest.fn().mockResolvedValue(response);
  mockSupabase.from.mockReturnValue({
    select: jest.fn().mockReturnValue({
      eq: jest.fn().mockReturnValue({
        gt: jest.fn().mockReturnValue({
          order: jest.fn().mockReturnValue({
            limit,
          }),
        }),
      }),
    }),
  });
  return limit;
}

describe('fetchBestMeals', () => {
  it('returns the top scored meals', async () => {
    mockBestMealQuery({
      data: [
        { id: 'low', restaurant_name: 'Salad Bar', total: 15, calories_per_dollar: 30 },
        { id: 'high', restaurant_name: 'Taco Stand', total: 10, calories_per_dollar: 200 },
      ],
      error: null,
    });

    const meals = await fetchBestMeals('user-1');

    expect(meals.map((meal) => meal.restaurantName)).toEqual(['Taco Stand', 'Salad Bar']);
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });

  it('uses the cache when the query fails', async () => {
    mockBestMealQuery({ data: null, error: { message: 'offline' } });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify([{ id: '1', restaurantName: 'Cached Grill', score: 90 }])
    );

    const meals = await fetchBestMeals('user-1');
    expect(meals[0]?.restaurantName).toBe('Cached Grill');
  });

  it('throws when the query and the cache both fail', async () => {
    mockBestMealQuery({ data: null, error: { message: 'offline' } });

    await expect(fetchBestMeals('user-1')).rejects.toThrow('Failed to fetch best meals');
  });

  it('returns the sample meals in demo mode without calling Supabase', async () => {
    process.env.EXPO_PUBLIC_DEMO = '1';
    resetDemoState();
    try {
      const meals = await fetchBestMeals(DEMO_USER_ID);
      expect(meals.map((meal) => meal.restaurantName)).toEqual([
        'Sample Burger (sample)',
        'Sample Salad (sample)',
      ]);
      expect(meals.map((meal) => meal.score)).toEqual([180, 30]);
    } finally {
      delete process.env.EXPO_PUBLIC_DEMO;
    }
  });
});
