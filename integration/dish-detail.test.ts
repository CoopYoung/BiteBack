import { createClient } from '@supabase/supabase-js';
import { fetchDishDetail, saveMealRating, saveReceipt, setUserBlock } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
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
): Promise<{ receiptId: string; lineItemId: string }> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: price,
    total: price,
    totalCalories: calories,
    locationCity: city,
  });
  const { data, error } = await user.client
    .from('line_items')
    .insert({
      receipt_id: receiptId,
      item_name: item,
      price,
      quantity: 1,
      calories,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'line item insert failed');
  return { receiptId, lineItemId: data.id as string };
}

describe('dish detail', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns aggregates, similar dishes, and viewer-visible prices', async () => {
    const city = `Dishdetail ${Date.now().toString(36)}`;
    const diners = await Promise.all([
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
    ]);
    created.push(...diners);

    const crowdItems = [];
    for (const diner of diners) {
      crowdItems.push(await saveDish(diner, 'Crowd Kitchen', city, 'Chicken Burrito', 10, 800));
      await saveDish(diner, 'Quiet Gem', city, 'chicken burrito', 7, 900);
    }

    await useApiAs(diners[0]);
    await saveMealRating({
      userId: diners[0].id,
      receiptId: crowdItems[0]?.receiptId ?? '',
      lineItemId: crowdItems[0]?.lineItemId,
      taste: 5,
      quality: 4,
      portion: 4,
      wouldOrderAgain: true,
    });

    const anon = anonClient();
    const anonDetail = await anon.rpc('get_dish_detail', {
      p_city: city,
      p_restaurant: 'Crowd Kitchen',
      p_item: 'Chicken Burrito',
    });
    expect(anonDetail.error).not.toBeNull();

    const weeksWrite = await diners[0].client.from('item_bitter_score_weeks').insert({
      restaurant_key: 'crowd kitchen',
      city_key: city.toLowerCase(),
      item_key: 'chicken burrito',
      week_start: '2026-12-01',
      score: 10,
      band: 'bitter',
      sample_count: 1,
    });
    expect(weeksWrite.error).not.toBeNull();

    const snapshot = await diners[0].client.rpc('snapshot_item_bitter_score_weeks');
    expect(snapshot.error).not.toBeNull();

    await useApiAs(diners[0]);
    const detail = await fetchDishDetail(city, 'Crowd Kitchen', 'Chicken Burrito');
    expect(detail).not.toBeNull();
    expect(detail?.itemKey).toBe('chicken burrito');
    expect(detail?.sampleCount).toBeGreaterThanOrEqual(4);
    expect(detail?.typicalPrice).toBe(10);
    expect(detail?.tasteAvg).toBe(5);
    expect(detail?.priceHistory.length).toBeGreaterThan(0);
    expect(detail?.similarDishes.some((row) => row.restaurantKey === 'quiet gem')).toBe(true);
    expect(JSON.stringify(detail)).not.toMatch(/user_id|receipt_id|email/);

    await setUserBlock(diners[0].id, diners[3].id, true);
    const blocked = await fetchDishDetail(city, 'Crowd Kitchen', 'Chicken Burrito');
    expect(blocked?.sampleCount).toBe(3);
    expect(blocked?.typicalPrice).toBe(10);
  });

  it('skips score_excluded ratings in the public averages', async () => {
    const city = `Dishexcl ${Date.now().toString(36)}`;
    const diners = await Promise.all([createTestUser(city), createTestUser(city)]);
    created.push(...diners);
    const first = await saveDish(diners[0], 'Crowd Kitchen', city, 'Chicken Burrito', 9, 700);
    await saveDish(diners[1], 'Crowd Kitchen', city, 'Chicken Burrito', 9, 700);

    await useApiAs(diners[0]);
    await saveMealRating({
      userId: diners[0].id,
      receiptId: first.receiptId,
      lineItemId: first.lineItemId,
      taste: 5,
      quality: 5,
      portion: 5,
      wouldOrderAgain: true,
    });
    await service
      .from('meal_ratings')
      .update({ score_excluded: true })
      .eq('user_id', diners[0].id)
      .eq('receipt_id', first.receiptId);

    const detail = await fetchDishDetail(city, 'Crowd Kitchen', 'chicken burrito');
    expect(detail?.tasteAvg).toBeNull();
    expect(detail?.ratingCount).toBe(0);
  });
});
