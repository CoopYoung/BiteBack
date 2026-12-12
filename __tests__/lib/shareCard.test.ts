import { bestMeals } from '@/lib/shareCard';

describe('bestMeals', () => {
  const taco = {
    id: 'taco',
    restaurant_name: 'Taco Stand',
    total: 10,
    calories_per_dollar: 200,
  };
  const salad = {
    id: 'salad',
    restaurant_name: 'Salad Bar',
    total: '15.00',
    calories_per_dollar: '30',
  };

  it('ranks scored meals and keeps the top three', () => {
    const meals = bestMeals([
      salad,
      { id: 'draft', restaurant_name: 'Draft', total: 0, calories_per_dollar: 500 },
      { id: 'empty', restaurant_name: 'Empty', total: 4, calories_per_dollar: 0 },
      taco,
      { id: 'mid', restaurant_name: 'Mid', total: 8, calories_per_dollar: 80 },
      { id: 'low', restaurant_name: 'Low', total: 9, calories_per_dollar: 40 },
    ]);

    expect(meals.map((meal) => meal.restaurantName)).toEqual([
      'Taco Stand',
      'Mid',
      'Low',
    ]);
    expect(meals[0]?.score).toBe(200);
    expect(meals[1]?.score).toBe(80);
  });

  it('returns nothing when every receipt is a draft', () => {
    expect(
      bestMeals([{ id: 'draft', restaurant_name: 'Draft', total: 0, calories_per_dollar: 0 }])
    ).toEqual([]);
  });
});
