import {
  compareRestaurantParams,
  parseCompareMode,
  parseCompareRestaurantParams,
  recommendRestaurants,
  restaurantCompareFromPayload,
  restaurantDisplayName,
  type ComparedRestaurant,
} from '@/lib/compareRestaurants';

function place(partial: Partial<ComparedRestaurant> & Pick<ComparedRestaurant, 'restaurantName' | 'city'>): ComparedRestaurant {
  return {
    restaurantKey: partial.restaurantName.toLowerCase(),
    cityKey: partial.city.toLowerCase(),
    score: 80,
    band: 'sweet',
    bandLabel: 'Sweet deal',
    confidence: 'med',
    sampleCount: 8,
    tasteScore: 80,
    qualityScore: 80,
    valueScore: 80,
    typicalPrice: 10,
    caloriesPerDollar: 150,
    pricedSampleCount: 6,
    scoreDelta: 0,
    sparkline: [],
    ...partial,
  };
}

describe('compare restaurant params', () => {
  it('defaults unknown modes to meals and skips invalid slots', () => {
    expect(parseCompareMode('nope')).toBe('meals');
    expect(parseCompareMode('restaurants')).toBe('restaurants');
    expect(
      parseCompareRestaurantParams({
        r1: 'Taco Stand',
        c1: 'Austin',
        r2: 'Taco Stand',
        c2: '',
        r3: 'Taco Stand',
        c3: 'Austin',
      }),
    ).toEqual([{ restaurantName: 'Taco Stand', city: 'Austin' }]);
  });

  it('keeps the same name in two cities as separate picks', () => {
    expect(
      parseCompareRestaurantParams({
        r1: 'Taco Stand',
        c1: 'Austin',
        r2: 'Taco Stand',
        c2: 'Dallas',
      }),
    ).toHaveLength(2);
    expect(restaurantDisplayName('Taco Stand', 'Dallas')).toBe('Taco Stand in Dallas');
  });

  it('clears restaurant slots in meals mode', () => {
    expect(compareRestaurantParams('meals', [{ restaurantName: 'Taco Stand', city: 'Austin' }]).r1).toBe('');
  });
});

describe('recommendRestaurants', () => {
  it('names a winner when both scores are confident', () => {
    const result = recommendRestaurants([
      place({ restaurantName: 'Crowd Kitchen', city: 'Austin', score: 84, tasteScore: 70 }),
      place({ restaurantName: 'Quiet Gem', city: 'Austin', score: 72, tasteScore: 90, typicalPrice: 8 }),
    ]);
    expect(result.kind).toBe('winner');
    expect(result.headline).toContain('Crowd Kitchen in Austin');
    expect(result.detail).toContain('Quiet Gem in Austin tastes better');
  });

  it('marks a rounded tie', () => {
    const result = recommendRestaurants([
      place({ restaurantName: 'A', city: 'Austin', score: 80.2 }),
      place({ restaurantName: 'B', city: 'Austin', score: 80.4 }),
    ]);
    expect(result.kind).toBe('tie');
    expect(result.headline).toBe('These restaurants tie');
  });

  it('does not declare a confident winner when confidence is low', () => {
    const result = recommendRestaurants([
      place({ restaurantName: 'A', city: 'Austin', score: 90, confidence: 'low', sampleCount: 2 }),
      place({ restaurantName: 'B', city: 'Austin', score: 70 }),
    ]);
    expect(result.kind).toBe('insufficient');
    expect(result.winnerKeys).toEqual([]);
  });
});

describe('restaurantCompareFromPayload', () => {
  it('drops dishes that are not shared and ignores malformed rows', () => {
    const parsed = restaurantCompareFromPayload({
      restaurants: [
        {
          restaurant_key: 'taco stand',
          city_key: 'austin',
          restaurant_name: 'Taco Stand',
          city: 'Austin',
          score: '81',
        },
        { restaurant_name: 'Nope' },
      ],
      shared_dishes: [
        {
          item_key: 'taco',
          item_name: 'Taco',
          spots: [{ restaurant_key: 'taco stand', city_key: 'austin', typical_price: 3 }],
        },
      ],
    });
    expect(parsed.restaurants).toHaveLength(1);
    expect(parsed.restaurants[0].score).toBe(81);
    expect(parsed.sharedDishes).toHaveLength(0);
  });
});
