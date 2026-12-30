import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchRestaurantCompare } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('fetchRestaurantCompare', () => {
  it('calls the aggregate compare RPC and never selects user rows', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: {
        restaurants: [
          {
            restaurant_key: 'taco stand',
            city_key: 'austin',
            restaurant_name: 'Taco Stand',
            city: 'Austin',
            score: 82,
            band: 'sweet',
            confidence: 'med',
            sample_count: 8,
          },
        ],
        shared_dishes: [],
      },
      error: null,
    });

    const result = await fetchRestaurantCompare([
      { restaurantName: 'Taco Stand', city: 'Austin' },
      { restaurantName: 'Taco Stand', city: 'Austin' },
    ]);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('compare_restaurants', {
      p_restaurants: ['Taco Stand'],
      p_cities: ['Austin'],
    });
    expect(mockSupabase.from).not.toHaveBeenCalledWith('users');
    expect(result.restaurants[0].restaurantName).toBe('Taco Stand');
  });
});
