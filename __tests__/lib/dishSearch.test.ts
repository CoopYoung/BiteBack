import {
  DISH_SEARCH_MIN_SAMPLES,
  DISH_SEARCH_QUERY_MAX,
  aggregateDishSearchHits,
  dietUsesVegetarianTags,
  dishSearchPageSize,
  normalizeDishSearch,
  pageDishSearchHits,
  type DishSearchSample,
} from '@/lib/dishSearch';

function sample(partial: Partial<DishSearchSample> & Pick<DishSearchSample, 'itemName' | 'restaurantName'>): DishSearchSample {
  return {
    city: 'Austin',
    price: 8,
    calories: 800,
    seenAt: '2026-12-20T12:00:00.000Z',
    userId: 'u1',
    score: 70,
    ...partial,
  };
}

describe('dish search helpers', () => {
  it('bounds query length and page size', () => {
    expect(normalizeDishSearch(`  ${'a'.repeat(100)}  `)).toHaveLength(DISH_SEARCH_QUERY_MAX);
    expect(dishSearchPageSize(0)).toBe(1);
    expect(dishSearchPageSize(500)).toBe(50);
  });

  it('matches diet only from existing vegetarian or vegan profile flags', () => {
    expect(dietUsesVegetarianTags({ vegan: false, vegetarian: true, keto: true, allergies: ['peanuts'] })).toBe(true);
    expect(dietUsesVegetarianTags({ vegan: false, vegetarian: false, keto: true, allergies: ['peanuts'] })).toBe(false);
  });

  it('ranks well-sampled dishes above sparse high scores and hides tiny samples', () => {
    const hits = aggregateDishSearchHits(
      [
        sample({ itemName: 'Chicken burrito', restaurantName: 'Crowd Kitchen', score: 72 }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'Crowd Kitchen', score: 72, userId: 'u2' }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'Crowd Kitchen', score: 72, userId: 'u3' }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'Crowd Kitchen', score: 72, userId: 'u4' }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'Crowd Kitchen', score: 72, userId: 'u5' }),
        sample({ itemName: 'chicken burrito', restaurantName: 'Quiet Gem', score: 95, price: 7 }),
        sample({ itemName: 'chicken burrito', restaurantName: 'Quiet Gem', score: 95, price: 7, userId: 'u2' }),
        sample({ itemName: 'One-off taco', restaurantName: 'Quiet Gem', score: 99 }),
      ],
      { city: 'Austin', query: 'burrito', now: new Date('2026-12-29T00:00:00.000Z') },
    );
    expect(hits.map((row) => row.restaurantName)).toEqual(['Crowd Kitchen', 'Quiet Gem']);
    expect(hits[0]?.sampleCount).toBeGreaterThanOrEqual(5);
    expect(hits.every((row) => row.sampleCount >= DISH_SEARCH_MIN_SAMPLES)).toBe(true);
    expect(hits.some((row) => row.itemName === 'One-off taco')).toBe(false);
  });

  it('filters price, calories, recency, diet, hidden, and blocked samples', () => {
    const hits = aggregateDishSearchHits(
      [
        sample({ itemName: 'Veggie bowl', restaurantName: 'Crowd Kitchen', price: 9, calories: 700, vegetarianUp: 4, score: 80 }),
        sample({ itemName: 'Veggie bowl', restaurantName: 'Crowd Kitchen', price: 9, calories: 700, vegetarianUp: 4, score: 80, userId: 'u2' }),
        sample({ itemName: 'Steak bowl', restaurantName: 'Crowd Kitchen', price: 14, calories: 900, vegetarianUp: 0, score: 60 }),
        sample({ itemName: 'Steak bowl', restaurantName: 'Crowd Kitchen', price: 14, calories: 900, vegetarianUp: 0, score: 60, userId: 'u2' }),
        sample({
          itemName: 'Veggie bowl',
          restaurantName: 'Old Spot',
          price: 8,
          calories: 700,
          vegetarianUp: 3,
          seenAt: '2026-08-01T00:00:00.000Z',
        }),
        sample({
          itemName: 'Veggie bowl',
          restaurantName: 'Old Spot',
          price: 8,
          calories: 700,
          vegetarianUp: 3,
          seenAt: '2026-08-02T00:00:00.000Z',
          userId: 'u2',
        }),
        sample({ itemName: 'Veggie bowl', restaurantName: 'Hidden Spot', hidden: true }),
        sample({ itemName: 'Veggie bowl', restaurantName: 'Hidden Spot', hidden: true, userId: 'u2' }),
        sample({ itemName: 'Veggie bowl', restaurantName: 'Blocked Spot', blocked: true }),
        sample({ itemName: 'Veggie bowl', restaurantName: 'Blocked Spot', blocked: true, userId: 'u2' }),
      ],
      {
        city: 'Austin',
        query: 'bowl',
        now: new Date('2026-12-29T00:00:00.000Z'),
        filters: { maxPrice: 10, minCalories: 650, matchDiet: true, seenDays: 30, sort: 'price' },
      },
    );
    expect(hits.map((row) => row.restaurantName)).toEqual(['Crowd Kitchen']);
    expect(hits[0]?.itemName).toBe('Veggie bowl');
  });

  it('pages with a stable keyset cursor', () => {
    const hits = aggregateDishSearchHits(
      [
        sample({ itemName: 'Chicken burrito', restaurantName: 'A Kitchen', score: 80 }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'A Kitchen', score: 80, userId: 'u2' }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'B Kitchen', score: 70 }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'B Kitchen', score: 70, userId: 'u2' }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'C Kitchen', score: 60 }),
        sample({ itemName: 'Chicken burrito', restaurantName: 'C Kitchen', score: 60, userId: 'u2' }),
      ],
      { city: 'austin', query: 'CHICKEN' },
    );
    const first = pageDishSearchHits(hits, { limit: 2, sort: 'bitter' });
    expect(first).toHaveLength(2);
    const second = pageDishSearchHits(hits, {
      limit: 2,
      sort: 'bitter',
      cursor: {
        rankBucket: first[1].rankBucket,
        sortValue: first[1].sortValue,
        restaurantKey: first[1].restaurantKey,
        itemKey: first[1].itemKey,
      },
    });
    expect(second.map((row) => row.restaurantKey)).toEqual(['c kitchen']);
    expect(second[0]?.restaurantKey).not.toBe(first[1]?.restaurantKey);
  });
});
