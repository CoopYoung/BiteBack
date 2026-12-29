import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  fetchCityBitterScores,
  fetchItemBitterScores,
  fetchRestaurantBitterScore,
} from '@/lib/api';

const row = {
  restaurant_key: 'taco stand',
  city_key: 'austin',
  restaurant_name: 'Taco Stand',
  city: 'Austin',
  score: 82,
  raw_score: 88,
  band: 'sweet',
  confidence: 'med',
  sample_count: 8,
  value_score: 90,
  taste_score: 75,
  quality_score: 70,
  portion_score: 60,
  would_order_again_score: 80,
  consistency_score: 85,
};

beforeEach(() => {
  resetSupabaseMocks();
});

describe('Bitter Scale queries', () => {
  it('loads one restaurant aggregate without selecting user rows', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: [row], error: null });
    mockSupabase.from.mockReturnValue(builder);

    const score = await fetchRestaurantBitterScore('Taco Stand', 'Austin');
    expect(score?.score).toBe(82);
    expect(score?.bandLabel).toBe('Sweet deal');
    expect(mockSupabase.from).toHaveBeenCalledWith('restaurant_bitter_scores');
    expect(builder.select).toHaveBeenCalledWith(
      expect.stringContaining('restaurant_key, city_key, restaurant_name'),
    );
    expect(builder.eq).toHaveBeenCalledWith('restaurant_key', 'taco stand');
    expect(builder.eq).toHaveBeenCalledWith('city_key', 'austin');
  });

  it('loads item aggregates and a city list', async () => {
    const itemBuilder = createQueryBuilder();
    itemBuilder._setResponse({
      data: [{ ...row, item_key: 'chicken taco', score: 70 }],
      error: null,
    });
    mockSupabase.from.mockReturnValueOnce(itemBuilder);
    await expect(fetchItemBitterScores('Taco Stand', 'Austin')).resolves.toEqual([
      expect.objectContaining({ itemKey: 'chicken taco', score: 70 }),
    ]);

    const cityBuilder = createQueryBuilder();
    cityBuilder._setResponse({ data: [row], error: null });
    mockSupabase.from.mockReturnValueOnce(cityBuilder);
    await expect(fetchCityBitterScores('Austin')).resolves.toEqual([
      expect.objectContaining({ restaurantKey: 'taco stand' }),
    ]);
  });
});
