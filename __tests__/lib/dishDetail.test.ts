import {
  aggregateDishDetail,
  dishDetailFromRow,
  dishHasEnoughSamples,
  dishNamesClose,
  priceBarHeights,
  utcWeekStart,
} from '@/lib/dishDetail';

describe('dish detail helpers', () => {
  it('parses an RPC row and nested JSON', () => {
    const detail = dishDetailFromRow({
      item_key: 'chicken burrito',
      item_name: 'Chicken burrito',
      restaurant_key: 'crowd kitchen',
      restaurant_name: 'Crowd Kitchen',
      city_key: 'austin',
      city: 'Austin',
      typical_price: '8.5',
      typical_calories: 920,
      price_min: 8,
      price_max: 9,
      calories_min: 880,
      calories_max: 940,
      calories_per_dollar: 108.2,
      score: 81,
      band: 'sweet',
      confidence: 'med',
      sample_count: 6,
      taste_avg: 4.5,
      quality_avg: 4,
      portion_avg: 4,
      would_order_again_pct: 80,
      rating_count: 5,
      price_history: [{ week_start: '2026-12-01', median_price: 8.5, sample_count: 3 }],
      bitter_history: [{ week_start: '2026-12-01', score: 80, band: 'sweet', sample_count: 6 }],
      tags: [{ tag: 'filling', up_votes: 4, down_votes: 0 }],
      similar_dishes: [
        {
          item_key: 'chicken burrito',
          item_name: 'Chicken burrito',
          restaurant_key: 'quiet gem',
          restaurant_name: 'Quiet Gem',
          city_key: 'austin',
          city: 'Austin',
          typical_price: 7.25,
          typical_calories: 880,
          calories_per_dollar: 121,
          score: 78,
          band: 'solid',
          sample_count: 3,
        },
      ],
    });
    expect(detail?.itemName).toBe('Chicken burrito');
    expect(detail?.typicalPrice).toBe(8.5);
    expect(detail?.priceHistory).toHaveLength(1);
    expect(detail?.similarDishes[0]?.restaurantName).toBe('Quiet Gem');
    expect(dishHasEnoughSamples(detail)).toBe(true);
  });

  it('treats close names after item_key normalization', () => {
    expect(dishNamesClose('Chicken Burrito', 'chicken burrito')).toBe(true);
    expect(dishNamesClose('chicken burrito bowl', 'burrito')).toBe(true);
    expect(dishNamesClose('taco', 'burrito')).toBe(false);
  });

  it('aggregates capped samples, skips blocked diners, and finds cheaper matches', () => {
    const samples = [
      {
        itemName: 'Chicken burrito',
        restaurantName: 'Crowd Kitchen',
        city: 'Austin',
        price: 10,
        calories: 800,
        seenAt: '2026-12-01T00:00:00.000Z',
        userId: 'a',
      },
      {
        itemName: 'Chicken burrito',
        restaurantName: 'Crowd Kitchen',
        city: 'Austin',
        price: 12,
        calories: 820,
        seenAt: '2026-12-08T00:00:00.000Z',
        userId: 'b',
      },
      {
        itemName: 'Chicken burrito',
        restaurantName: 'Crowd Kitchen',
        city: 'Austin',
        price: 4,
        calories: 900,
        seenAt: '2026-12-09T00:00:00.000Z',
        userId: 'blocked',
        blocked: true,
      },
    ];
    const detail = aggregateDishDetail({
      city: 'Austin',
      restaurant: 'Crowd Kitchen',
      item: 'Chicken burrito',
      samples,
      ratings: [
        {
          userId: 'a',
          itemKey: 'chicken burrito',
          restaurantKey: 'crowd kitchen',
          cityKey: 'austin',
          taste: 5,
          quality: 4,
          portion: 4,
          wouldOrderAgain: true,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          userId: 'x',
          itemKey: 'chicken burrito',
          restaurantKey: 'crowd kitchen',
          cityKey: 'austin',
          taste: 1,
          quality: 1,
          portion: 1,
          wouldOrderAgain: false,
          createdAt: '2026-12-01T00:00:00.000Z',
          scoreExcluded: true,
        },
      ],
      tagVotes: [
        {
          userId: 'a',
          itemName: 'chicken burrito',
          restaurantName: 'crowd kitchen',
          tag: 'filling',
          vote: 1,
        },
      ],
      bitterScore: 70,
      similarPool: [
        {
          itemKey: 'chicken burrito',
          itemName: 'Chicken burrito',
          restaurantKey: 'quiet gem',
          restaurantName: 'Quiet Gem',
          cityKey: 'austin',
          city: 'Austin',
          typicalPrice: 7,
          typicalCalories: 880,
          caloriesPerDollar: 125,
          score: 80,
          band: 'sweet',
          sampleCount: 3,
        },
      ],
    });
    expect(detail?.sampleCount).toBe(2);
    expect(detail?.typicalPrice).toBe(11);
    expect(detail?.tasteAvg).toBe(5);
    expect(detail?.tags[0]?.tag).toBe('filling');
    expect(detail?.similarDishes[0]?.restaurantName).toBe('Quiet Gem');
    expect(detail?.priceHistory.length).toBeGreaterThan(0);
  });

  it('returns no dish when only blocked contributors remain and uses exact tags', () => {
    const sample = {
      itemName: 'Chicken Burrito',
      restaurantName: 'Crowd Kitchen',
      city: 'Austin',
      price: 10,
      calories: 800,
      seenAt: '2026-12-01T00:00:00.000Z',
      userId: 'blocked',
      blocked: true,
    };
    const base = {
      city: 'Austin',
      restaurant: 'Crowd Kitchen',
      item: 'Chicken Burrito',
      ratings: [],
      tagVotes: [
        { userId: 'a', itemName: 'chicken burrito bowl', restaurantName: 'crowd kitchen', tag: 'large', vote: 1 as const },
        { userId: 'a', itemName: 'chicken burrito', restaurantName: 'crowd kitchen', tag: 'fresh', vote: 1 as const },
      ],
      bitterScore: 70,
      hideWhenEmpty: true,
    };
    expect(aggregateDishDetail({ ...base, samples: [sample] })).toBeNull();
    const visible = aggregateDishDetail({ ...base, samples: [{ ...sample, userId: 'a', blocked: false }] });
    expect(visible?.tags.map((tag) => tag.tag)).toEqual(['fresh']);
  });

  it('builds bar heights from weekly medians', () => {
    const bars = priceBarHeights(
      [
        { weekStart: '2026-12-01', medianPrice: 5, sampleCount: 2 },
        { weekStart: '2026-12-08', medianPrice: 10, sampleCount: 2 },
      ],
      40,
    );
    expect(bars[1]?.height).toBe(40);
    expect(utcWeekStart('2026-12-09T12:00:00.000Z')).toBe('2026-12-07');
  });
});
