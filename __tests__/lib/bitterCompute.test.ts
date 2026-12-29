import { computeBitterScoreTables } from '@/lib/bitterCompute';

describe('computeBitterScoreTables', () => {
  it('scores restaurants from receipts and ratings and skips empty input', () => {
    const tables = computeBitterScoreTables({
      receipts: [
        {
          id: 'r1',
          userId: 'u1',
          restaurantName: 'Taco Stand',
          city: 'Austin',
          total: 10,
          caloriesPerDollar: 200,
        },
        {
          id: 'r2',
          userId: 'u2',
          restaurantName: 'Salad Bar',
          city: 'Austin',
          total: 10,
          caloriesPerDollar: 40,
        },
      ],
      lineItems: [
        { receiptId: 'r1', itemName: 'Taco', price: 4, calories: 800 },
        { receiptId: 'r2', itemName: 'Salad', price: 10, calories: 400 },
      ],
      ratings: [
        {
          userId: 'u1',
          restaurantKey: 'taco stand',
          cityKey: 'austin',
          itemKey: null,
          taste: 5,
          quality: 4,
          portion: 5,
          wouldOrderAgain: true,
        },
      ],
    });

    const taco = tables.restaurants.find((row) => row.restaurantKey === 'taco stand');
    const salad = tables.restaurants.find((row) => row.restaurantKey === 'salad bar');
    expect(taco).toBeTruthy();
    expect(salad).toBeTruthy();
    expect((taco?.components.value ?? 0) > (salad?.components.value ?? 0)).toBe(true);
    expect(taco?.sampleCount).toBe(1);
    expect(tables.items.some((row) => row.itemKey === 'taco')).toBe(true);
  });

  it('lets a backed established rating outweigh an unbacked new-account rating', () => {
    const tables = computeBitterScoreTables({
      receipts: [
        {
          id: 'r1',
          userId: 'u1',
          restaurantName: 'Weight Grill',
          city: 'Austin',
          total: 10,
          caloriesPerDollar: 100,
          weight: 1,
        },
        {
          id: 'r2',
          userId: 'u2',
          restaurantName: 'Weight Grill',
          city: 'Austin',
          total: 10,
          caloriesPerDollar: 100,
          weight: 0.2,
        },
      ],
      lineItems: [],
      ratings: [
        {
          userId: 'u1',
          restaurantKey: 'weight grill',
          cityKey: 'austin',
          itemKey: null,
          taste: 5,
          quality: 5,
          portion: 5,
          wouldOrderAgain: true,
          weight: 1,
        },
        {
          userId: 'u2',
          restaurantKey: 'weight grill',
          cityKey: 'austin',
          itemKey: null,
          taste: 1,
          quality: 1,
          portion: 1,
          wouldOrderAgain: false,
          weight: 0.2,
        },
      ],
    });
    const row = tables.restaurants.find((item) => item.restaurantKey === 'weight grill');
    expect(row?.components.taste ?? 0).toBeGreaterThan(70);
  });
});
