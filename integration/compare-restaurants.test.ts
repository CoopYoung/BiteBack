import { createClient } from '@supabase/supabase-js';
import { fetchRestaurantCompare, saveMealRating, saveReceipt, setUserBlock } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

function anonClient() {
  return createClient(
    process.env.EXPO_PUBLIC_SUPABASE_URL as string,
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function saveDish(
  user: TestUser,
  restaurant: string,
  city: string,
  item: string,
  price: number,
  calories: number,
): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: price,
    total: price,
    totalCalories: calories,
    locationCity: city,
  });
  const { error } = await user.client.from('line_items').insert({
    receipt_id: receiptId,
    item_name: item,
    price,
    quantity: 1,
    calories,
  });
  if (error) throw new Error(error.message);
  return receiptId;
}

describe('compare restaurants', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns aggregates, shared dishes, and city-distinct names without receipt ids', async () => {
    const city = `Compareville ${Date.now().toString(36)}`;
    const otherCity = `Otherville ${Date.now().toString(36)}`;
    const diners = await Promise.all([
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
    ]);
    created.push(...diners);

    for (const diner of diners) {
      const receiptId = await saveDish(diner, 'Crowd Kitchen', city, 'Chicken Burrito', 10, 900);
      await saveDish(diner, 'Quiet Gem', city, 'chicken burrito', 7, 880);
      await saveDish(diner, 'Crowd Kitchen', otherCity, 'Chicken Burrito', 12, 700);
      await useApiAs(diner);
      await saveMealRating({
        userId: diner.id,
        receiptId,
        lineItemId: null,
        taste: 5,
        quality: 4,
        portion: 4,
        wouldOrderAgain: true,
      });
    }

    await useApiAs(diners[0]);
    const result = await fetchRestaurantCompare([
      { restaurantName: 'Crowd Kitchen', city },
      { restaurantName: 'Quiet Gem', city },
      { restaurantName: 'Crowd Kitchen', city: otherCity },
    ]);

    expect(result.restaurants).toHaveLength(3);
    expect(result.restaurants.map((row) => `${row.restaurantName}|${row.cityKey}`)).toEqual(
      expect.arrayContaining([
        `Crowd Kitchen|${city.toLowerCase()}`,
        `Quiet Gem|${city.toLowerCase()}`,
        `Crowd Kitchen|${otherCity.toLowerCase()}`,
      ]),
    );
    expect(result.restaurants.every((row) => row.typicalPrice != null)).toBe(true);
    expect(result.restaurants.every((row) => row.caloriesPerDollar != null)).toBe(true);
    expect(result.sharedDishes.some((dish) => dish.itemKey.includes('burrito'))).toBe(true);
    const payload = JSON.stringify(result);
    expect(payload).not.toMatch(/receipt/i);
    expect(payload).not.toContain(diners[1].id);

    const blocked = diners[1];
    await setUserBlock(diners[0].id, blocked.id, true);
    const afterBlock = await fetchRestaurantCompare([
      { restaurantName: 'Crowd Kitchen', city },
      { restaurantName: 'Quiet Gem', city },
    ]);
    const crowd = afterBlock.restaurants.find((row) => row.restaurantKey === 'crowd kitchen');
    expect(crowd?.pricedSampleCount).toBe(4);

    const anon = anonClient();
    const denied = await anon.rpc('compare_restaurants', {
      p_restaurants: ['Crowd Kitchen', 'Quiet Gem'],
      p_cities: [city, city],
    });
    expect(denied.error).toBeTruthy();
  });
});
