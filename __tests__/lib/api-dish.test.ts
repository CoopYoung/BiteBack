import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchDishDetail } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
});

describe('fetchDishDetail', () => {
  it('loads one dish from get_dish_detail and skips private tables', async () => {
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
          price_min: 8,
          price_max: 9,
          calories_min: 900,
          calories_max: 940,
          calories_per_dollar: 108.2,
          score: 81,
          band: 'sweet',
          confidence: 'med',
          sample_count: 6,
          taste_avg: 4.5,
          quality_avg: 4.2,
          portion_avg: 4,
          would_order_again_pct: 80,
          rating_count: 5,
          price_history: [],
          bitter_history: [],
          tags: [],
          similar_dishes: [],
        },
      ],
      error: null,
    });

    await expect(fetchDishDetail('', 'Crowd Kitchen', 'burrito')).resolves.toBeNull();
    expect(mockSupabase.rpc).not.toHaveBeenCalled();

    const detail = await fetchDishDetail('Austin', 'Crowd Kitchen', 'Chicken burrito');
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_dish_detail', {
      p_city: 'Austin',
      p_restaurant: 'Crowd Kitchen',
      p_item: 'Chicken burrito',
    });
    expect(detail?.restaurantName).toBe('Crowd Kitchen');
    expect(detail?.sampleCount).toBe(6);
    expect(mockSupabase.from).not.toHaveBeenCalledWith('users');
    expect(mockSupabase.from).not.toHaveBeenCalledWith('receipts');
    expect(mockSupabase.from).not.toHaveBeenCalledWith('city_dish_scores');
  });
});
