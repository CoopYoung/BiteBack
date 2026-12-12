import {
  analyzePriceWeeks,
  buildItemTrends,
  buildRestaurantTrend,
  describePriceTrend,
  describeQuote,
  normalizeItemName,
  PRICE_TREND_STABLE_RATIO,
  rollupPriceWeeks,
  toFiniteNumber,
} from '@/lib/prices';

describe('price trend analysis', () => {
  it('normalizes item names the same way item medians are stored', () => {
    expect(normalizeItemName('  Big Mac ')).toBe('big mac');
  });

  it('reads numeric strings from the database', () => {
    expect(toFiniteNumber('5.50')).toBe(5.5);
    expect(toFiniteNumber('')).toBeNull();
    expect(toFiniteNumber('nope')).toBeNull();
  });

  it('weights a shared week by sample count', () => {
    const weeks = rollupPriceWeeks([
      { weekStart: '2026-12-01', averagePrice: 10, sampleCount: 1 },
      { weekStart: '2026-12-01', averagePrice: 4, sampleCount: 3 },
    ]);

    expect(weeks).toEqual([
      { weekStart: '2026-12-01', averagePrice: 5.5, sampleCount: 4 },
    ]);
  });

  it('projects the last week-to-week rise forward', () => {
    const trend = analyzePriceWeeks(
      [
        { weekStart: '2026-11-23', averagePrice: 8, sampleCount: 2 },
        { weekStart: '2026-11-30', averagePrice: 10, sampleCount: 4 },
      ],
      [],
      8
    );

    expect(trend.direction).toBe('up');
    expect(trend.changeRatio).toBeCloseTo(0.25);
    expect(trend.predictedPrice).toBe(12);
    expect(trend.sampleCount).toBe(6);
    expect(trend.verdict).toBe('below');
    expect(describePriceTrend({ scope: 'restaurant', itemName: null, ...trend })).toContain(
      'Trending up 25%'
    );
    expect(describeQuote({ scope: 'item', itemName: 'Taco', ...trend })).toBe(
      '33% under the expected price'
    );
  });

  it('projects a drop and clamps the next price at zero', () => {
    const falling = analyzePriceWeeks(
      [
        { weekStart: '2026-11-23', averagePrice: 10, sampleCount: 1 },
        { weekStart: '2026-11-30', averagePrice: 8, sampleCount: 1 },
      ],
      []
    );
    expect(falling.direction).toBe('down');
    expect(falling.predictedPrice).toBe(6);

    const floored = analyzePriceWeeks(
      [
        { weekStart: '2026-11-23', averagePrice: 2, sampleCount: 1 },
        { weekStart: '2026-11-30', averagePrice: 0.5, sampleCount: 1 },
      ],
      []
    );
    expect(floored.predictedPrice).toBe(0);
  });

  it('treats a small move as steady', () => {
    const trend = analyzePriceWeeks(
      [
        { weekStart: '2026-11-23', averagePrice: 10, sampleCount: 3 },
        { weekStart: '2026-11-30', averagePrice: 10 * (1 + PRICE_TREND_STABLE_RATIO / 2), sampleCount: 3 },
      ],
      [],
      10.2
    );

    expect(trend.direction).toBe('stable');
    expect(trend.predictedPrice).toBeCloseTo(10.25, 1);
    expect(trend.verdict).toBe('typical');
    expect(describeQuote({ scope: 'item', itemName: 'Fries', ...trend })).toBe(
      'In line with the expected price'
    );
  });

  it('does not invent a trend from a single week', () => {
    const trend = analyzePriceWeeks(
      [{ weekStart: '2026-11-30', averagePrice: 7, sampleCount: 2 }],
      [{ itemName: 'taco', averagePrice: 9, medianPrice: 9, sampleCount: 10 }]
    );

    expect(trend.direction).toBe('unknown');
    expect(trend.predictedPrice).toBeNull();
    expect(trend.recentAverage).toBe(7);
    expect(trend.sampleCount).toBe(2);
    expect(describePriceTrend({ scope: 'restaurant', itemName: null, ...trend })).toContain(
      'Not enough weeks'
    );
  });

  it('falls back to item medians when no weeks exist', () => {
    const trend = analyzePriceWeeks(
      [],
      [
        { itemName: 'taco', averagePrice: 4, medianPrice: 4, sampleCount: 1 },
        { itemName: 'fries', averagePrice: 8, medianPrice: 8, sampleCount: 3 },
      ]
    );

    expect(trend.crowdAverage).toBe(7);
    expect(trend.sampleCount).toBe(4);
    expect(trend.direction).toBe('unknown');
  });

  it('does not treat a gap between populated weeks as next week', () => {
    const trend = analyzePriceWeeks(
      [
        { weekStart: '2026-03-02', averagePrice: 4, sampleCount: 3 },
        { weekStart: '2026-11-30', averagePrice: 8, sampleCount: 3 },
      ],
      [],
      8
    );

    expect(trend.direction).toBe('unknown');
    expect(trend.predictedPrice).toBeNull();
    expect(trend.changeRatio).toBeNull();
    expect(trend.recentAverage).toBe(8);
    expect(trend.verdict).toBe('typical');
  });

  it('ignores a previous price of zero', () => {
    const trend = analyzePriceWeeks(
      [
        { weekStart: '2026-11-23', averagePrice: 0, sampleCount: 1 },
        { weekStart: '2026-11-30', averagePrice: 5, sampleCount: 1 },
      ],
      []
    );

    expect(trend.direction).toBe('unknown');
    expect(trend.predictedPrice).toBeNull();
    expect(trend.recentAverage).toBe(5);
  });

  it('marks a quote above the expected price', () => {
    const trend = analyzePriceWeeks(
      [
        { weekStart: '2026-11-23', averagePrice: 10, sampleCount: 2 },
        { weekStart: '2026-11-30', averagePrice: 10, sampleCount: 2 },
      ],
      [],
      12
    );

    expect(trend.verdict).toBe('above');
    expect(describeQuote({ scope: 'item', itemName: 'Soda', ...trend })).toBe(
      '20% over the expected price'
    );
  });

  it('builds a restaurant rollup and per-item comparisons', () => {
    const history = [
      { itemName: 'taco', weekStart: '2026-11-23', averagePrice: 3, sampleCount: 2 },
      { itemName: 'fries', weekStart: '2026-11-23', averagePrice: 5, sampleCount: 2 },
      { itemName: 'taco', weekStart: '2026-11-30', averagePrice: 4, sampleCount: 2 },
      { itemName: 'fries', weekStart: '2026-11-30', averagePrice: 5, sampleCount: 2 },
    ];
    const medians = [
      { itemName: 'taco', averagePrice: 3.5, medianPrice: 3.5, sampleCount: 4 },
    ];

    const restaurant = buildRestaurantTrend(history, medians);
    expect(restaurant.scope).toBe('restaurant');
    expect(restaurant.recentAverage).toBe(4.5);
    expect(restaurant.previousAverage).toBe(4);
    expect(restaurant.direction).toBe('up');

    const items = buildItemTrends(history, medians, [
      { itemName: ' Taco ', price: 3 },
      { itemName: 'Burrito', price: 9 },
    ]);
    expect(items[0].itemName).toBe('Taco');
    expect(items[0].direction).toBe('up');
    expect(items[0].predictedPrice).toBe(5);
    expect(items[0].verdict).toBe('below');
    expect(items[1].direction).toBe('unknown');
    expect(items[1].verdict).toBe('unknown');
  });
});
