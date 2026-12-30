import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchDishFavorites, setDishFavorite } from '@/lib/api';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
  },
}));

describe('dish favorites API', () => {
  beforeEach(() => {
    resetSupabaseMocks();
  });

  it('loads the signed-in diner dishes newest first', async () => {
    mockSupabase.from.mockReturnValue(
      createQueryBuilder({
        data: [
          {
            city_key: 'austin',
            restaurant_key: 'crowd kitchen',
            item_key: 'chicken burrito',
            item_name: 'Chicken Burrito',
            restaurant_name: 'Crowd Kitchen',
            city: 'Austin',
            created_at: '2026-12-20T00:00:00.000Z',
          },
        ],
        error: null,
      }),
    );
    await expect(fetchDishFavorites('u1')).resolves.toEqual([
      expect.objectContaining({ item_key: 'chicken burrito' }),
    ]);
  });

  it('rejects a blank dish save', async () => {
    await expect(
      setDishFavorite('u1', { itemName: '  ', restaurantName: 'Cafe', city: 'Austin' }, true),
    ).rejects.toThrow('Dish, restaurant, and city are required');
  });
});
