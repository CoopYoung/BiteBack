import { compareMeals } from '@/lib/compare';

const grill = {
  id: 'grill',
  restaurant_name: 'Gallery Grill',
  total_calories: 1600,
  total: 8,
  calories_per_dollar: 200,
  created_at: '2026-12-17T18:00:00.000Z',
};

const salad = {
  id: 'salad',
  restaurant_name: 'Salad Stop',
  total_calories: '400',
  total: '10',
  calories_per_dollar: '40',
  created_at: '2026-12-16T18:00:00.000Z',
};

describe('compareMeals', () => {
  it('picks the higher calories per dollar', () => {
    const result = compareMeals(grill, salad);
    expect(result.winnerId).toBe('grill');
    expect(result.difference).toBe(160);
    expect(result.left.score).toBe(200);
    expect(result.right.calories).toBe(400);
    expect(result.right.total).toBe(10);
  });

  it('picks the second meal when it scores higher', () => {
    const result = compareMeals(salad, grill);
    expect(result.winnerId).toBe('grill');
    expect(result.left.name).toBe('Salad Stop');
  });

  it('treats an equal score as a tie', () => {
    const result = compareMeals(grill, { ...salad, calories_per_dollar: 200 });
    expect(result.winnerId).toBeNull();
    expect(result.difference).toBe(0);
  });
});
