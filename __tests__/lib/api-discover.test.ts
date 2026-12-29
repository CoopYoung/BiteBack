import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  fetchDiscoverCities,
  fetchDiscoverList,
  fetchRestaurantBitterWeeks,
  searchCityDishes,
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

  it('searches dishes through the city dish RPC and skips a blank query', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          item_key: 'chicken burrito',
          item_name: 'Chicken burrito',
          restaurant_key: 'crowd kitchen',
          restaurant_name: 'Crowd Kitchen',
          city_key: 'austin',
          city: 'Austin',
          typical_price: 8.5,
          typical_calories: 920,
          calories_per_dollar: 108.2,
          score: 81,
          band: 'sweet',
          confidence: 'med',
          sample_count: 6,
          last_seen_at: '2026-12-20T00:00:00.000Z',
          rank_bucket: 1,
          sort_value: 81,
        },
      ],
      error: null,
    });
    await expect(searchCityDishes('Austin', '   ')).resolves.toEqual([]);
    expect(mockSupabase.rpc).not.toHaveBeenCalled();

    const rows = await searchCityDishes('Austin', 'Chicken burrito', {
      sort: 'bitter',
      maxPrice: 12,
      seenDays: 30,
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'search_city_dishes',
      expect.objectContaining({
        p_city: 'Austin',
        p_query: 'Chicken burrito',
        p_sort: 'bitter',
        p_max_price: 12,
        p_seen_days: 30,
      }),
    );
    expect(rows[0]?.itemName).toBe('Chicken burrito');
    expect(rows[0]?.restaurantName).toBe('Crowd Kitchen');
    expect(mockSupabase.from).not.toHaveBeenCalledWith('users');
    expect(mockSupabase.from).not.toHaveBeenCalledWith('receipts');
  });
});

describe('Dish search sort cursor', () => {
  it('keeps a null sort value for dishes with an unknown price', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          item_key: 'freebie taco',
          item_name: 'Freebie taco',
          restaurant_key: 'crowd kitchen',
          restaurant_name: 'Crowd Kitchen',
          city_key: 'austin',
          city: 'Austin',
          typical_price: null,
          typical_calories: 300,
          calories_per_dollar: null,
          score: 50,
          band: 'meh',
          confidence: 'low',
          sample_count: 2,
          last_seen_at: null,
          rank_bucket: 0,
          sort_value: null,
        },
      ],
      error: null,
    });
    const rows = await searchCityDishes('Austin', 'taco', { sort: 'price' });
    expect(rows[0]?.sortValue).toBeNull();
  });
});
