import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  fetchDiscoverCities,
  fetchDiscoverList,
  fetchRestaurantBitterWeeks,
  searchCityRestaurants,
} from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('Discover queries', () => {
  it('loads city aggregates from the discover RPC', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          restaurant_key: 'crowd kitchen',
          city_key: 'austin',
          restaurant_name: 'Crowd Kitchen',
          city: 'Austin',
          score: 88,
          band: 'sweet',
          confidence: 'med',
          sample_count: 8,
          review_count: 2,
          score_delta: null,
          sparkline: [70, 72, 74, 76, 80, 84, 86, 88],
        },
      ],
      error: null,
    });

    const rows = await fetchDiscoverList('Austin', 'go_now');
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'list_discover_restaurants',
      expect.objectContaining({ p_city: 'Austin', p_list: 'go_now' }),
    );
    expect(rows[0]?.restaurantName).toBe('Crowd Kitchen');
    expect(rows[0]?.sparkline).toHaveLength(8);
    expect(mockSupabase.from).not.toHaveBeenCalledWith('users');
  });

  it('searches one city through the search RPC and skips a blank query', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: [], error: null });
    await expect(searchCityRestaurants('Austin', '   ')).resolves.toEqual([]);
    expect(mockSupabase.rpc).not.toHaveBeenCalled();

    await searchCityRestaurants('Austin', 'Taco%', { limit: 20, offset: 0 });
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'search_city_restaurants',
      expect.objectContaining({ p_city: 'Austin', p_query: 'Taco%', p_limit: 20, p_offset: 0 }),
    );
  });

  it('lists known cities and weekly snapshots', async () => {
    mockSupabase.rpc
      .mockResolvedValueOnce({
        data: [{ city_key: 'austin', city: 'Austin' }],
        error: null,
      })
      .mockResolvedValueOnce({
        data: [
          {
            restaurant_key: 'crowd kitchen',
            city_key: 'austin',
            week_start: '2026-12-28',
            score: 88,
            band: 'sweet',
            sample_count: 8,
          },
        ],
        error: null,
      });

    await expect(fetchDiscoverCities()).resolves.toEqual([{ cityKey: 'austin', city: 'Austin' }]);
    const weeks = await fetchRestaurantBitterWeeks('Crowd Kitchen', 'Austin');
    expect(weeks[0]?.weekStart).toBe('2026-12-28');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_restaurant_bitter_weeks', {
      p_restaurant: 'Crowd Kitchen',
      p_city: 'Austin',
    });
  });
});
