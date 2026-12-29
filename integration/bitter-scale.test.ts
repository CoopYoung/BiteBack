import { createClient } from '@supabase/supabase-js';
import {
  fetchCityBitterScores,
  fetchItemBitterScores,
  fetchRestaurantBitterScore,
  fetchRestaurantRatingSummary,
  saveMealRating,
  saveReceipt,
} from '@/lib/api';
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

async function saveScoredReceipt(
  user: TestUser,
  restaurant: string,
  city: string,
  calories: number,
  items: Array<{ item_name: string; price: number; quantity: number; calories: number }> = [],
): Promise<{ receiptId: string; itemIds: string[] }> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: calories,
    locationCity: city,
  });
  const itemIds: string[] = [];
  for (const item of items) {
    const { data, error } = await user.client
      .from('line_items')
      .insert({ receipt_id: receiptId, ...item })
      .select('id')
      .single();
    if (error || !data?.id) throw new Error(error?.message ?? 'line item failed');
    itemIds.push(data.id as string);
  }
  return { receiptId, itemIds };
}

describe('bitter scale', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('refreshes public aggregates after receipts and ratings, and blocks client writes', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    created.push(ada, nia);

    const adaMeal = await saveScoredReceipt(ada, 'Bitter Grill', 'Austin', 1800, [
      { item_name: 'House Bowl', price: 8, quantity: 1, calories: 1200 },
    ]);
    await saveScoredReceipt(nia, 'Bitter Grill', 'Austin', 400, [
      { item_name: 'house bowl', price: 10, quantity: 1, calories: 300 },
    ]);

    await useApiAs(ada);
    await saveMealRating({
      userId: ada.id,
      receiptId: adaMeal.receiptId,
      taste: 5,
      quality: 4,
      portion: 5,
      wouldOrderAgain: true,
    });
    await saveMealRating({
      userId: ada.id,
      receiptId: adaMeal.receiptId,
      lineItemId: adaMeal.itemIds[0],
      taste: 5,
      quality: 5,
      portion: 4,
      wouldOrderAgain: true,
    });

    const restaurant = await fetchRestaurantBitterScore('Bitter Grill', 'Austin');
    expect(restaurant).toBeTruthy();
    expect(restaurant?.sampleCount).toBeGreaterThanOrEqual(2);
    expect(restaurant?.score).toBeGreaterThan(0);
    expect(restaurant?.components.value).not.toBeNull();

    const items = await fetchItemBitterScores('Bitter Grill', 'Austin');
    expect(items.some((row) => row.itemKey === 'house bowl')).toBe(true);

    const city = await fetchCityBitterScores('Austin');
    expect(city.some((row) => row.restaurantKey === 'bitter grill')).toBe(true);

    const anon = anonClient();
    const anonRead = await anon
      .from('restaurant_bitter_scores')
      .select('restaurant_key, score, band, confidence, sample_count')
      .eq('restaurant_key', 'bitter grill');
    expect(anonRead.error).toBeNull();
    expect((anonRead.data ?? []).length).toBeGreaterThan(0);

    const forged = await ada.client.from('restaurant_bitter_scores').insert({
      restaurant_key: 'forged',
      city_key: 'austin',
      score: 99,
      raw_score: 99,
      band: 'sweet',
      confidence: 'high',
    });
    expect(forged.error).not.toBeNull();

    const draftId = await createDraftReceipt(ada.id, 'file:///draft.jpg');
    const beforeDraft = await fetchRestaurantBitterScore('Bitter Grill', 'Austin');
    await ada.client.from('receipts').update({ restaurant_name: 'Bitter Grill' }).eq('id', draftId);
    const afterDraft = await fetchRestaurantBitterScore('Bitter Grill', 'Austin');
    expect(afterDraft?.sampleCount).toBe(beforeDraft?.sampleCount);
  });

  it('does not let clients run the score refresh, and a city change refreshes both cities', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);

    const anon = anonClient();
    const anonRefresh = await anon.rpc('refresh_bitter_scores');
    expect(anonRefresh.error).not.toBeNull();
    const userRefresh = await ada.client.rpc('refresh_bitter_scores');
    expect(userRefresh.error).not.toBeNull();
    const serviceRefresh = await service.rpc('refresh_bitter_scores');
    expect(serviceRefresh.error).toBeNull();

    const meal = await saveScoredReceipt(ada, 'Move Grill', 'Austin', 1500);
    await saveScoredReceipt(ada, 'Stay Grill', 'Dallas', 900);
    const dallasBefore = await fetchRestaurantBitterScore('Move Grill', 'Dallas');
    expect(dallasBefore).toBeNull();

    const moved = await ada.client
      .from('receipts')
      .update({ location_city: 'Dallas' })
      .eq('id', meal.receiptId);
    expect(moved.error).toBeNull();

    await useApiAs(ada);
    expect(await fetchRestaurantBitterScore('Move Grill', 'Austin')).toBeNull();
    expect(await fetchRestaurantBitterScore('Move Grill', 'Dallas')).toBeTruthy();

    const { data: stored } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key, score, raw_score, prior_mean');
    const scoped = JSON.stringify(
      (stored ?? []).slice().sort((a, b) => `${a.restaurant_key}${a.city_key}`.localeCompare(`${b.restaurant_key}${b.city_key}`)),
    );
    const rebuilt = await service.rpc('refresh_bitter_scores');
    expect(rebuilt.error).toBeNull();
    const { data: full } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key, score, raw_score, prior_mean');
    const fullSorted = JSON.stringify(
      (full ?? []).slice().sort((a, b) => `${a.restaurant_key}${a.city_key}`.localeCompare(`${b.restaurant_key}${b.city_key}`)),
    );
    expect(scoped).toBe(fullSorted);
  });

  it('drops hidden authors from the stored score and keeps per-viewer blocks on live ratings', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    const sam = await createTestUser('Austin');
    created.push(ada, nia, sam);

    const adaMeal = await saveScoredReceipt(ada, 'Hide Grill', 'Austin', 1600);
    const niaMeal = await saveScoredReceipt(nia, 'Hide Grill', 'Austin', 1500);
    const samMeal = await saveScoredReceipt(sam, 'Hide Grill', 'Austin', 200);

    await ada.client.from('meal_ratings').insert({
      user_id: ada.id,
      receipt_id: adaMeal.receiptId,
      taste: 5,
      quality: 5,
      portion: 5,
      would_order_again: true,
    });
    await nia.client.from('meal_ratings').insert({
      user_id: nia.id,
      receipt_id: niaMeal.receiptId,
      taste: 4,
      quality: 4,
      portion: 4,
      would_order_again: true,
    });
    await sam.client.from('meal_ratings').insert({
      user_id: sam.id,
      receipt_id: samMeal.receiptId,
      taste: 1,
      quality: 1,
      portion: 1,
      would_order_again: false,
    });

    await useApiAs(ada);
    const beforeHide = await fetchRestaurantBitterScore('Hide Grill', 'Austin');
    expect(beforeHide?.sampleCount).toBe(3);

    const moderator = await createTestUser('Austin');
    created.push(moderator);
    const { error: roleError } = await service
      .from('user_roles')
      .insert({ user_id: moderator.id, role: 'moderator' });
    expect(roleError).toBeNull();
    const hidden = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'user',
      p_target_id: sam.id,
    });
    expect(hidden.error).toBeNull();

    const afterHide = await fetchRestaurantBitterScore('Hide Grill', 'Austin');
    expect(afterHide?.sampleCount).toBe(2);

    const { error: blockError } = await ada.client.from('user_blocks').insert({
      blocker_id: ada.id,
      blocked_id: nia.id,
    });
    expect(blockError).toBeNull();

    const storedAfterBlock = await fetchRestaurantBitterScore('Hide Grill', 'Austin');
    expect(storedAfterBlock?.sampleCount).toBe(2);

    const live = await fetchRestaurantRatingSummary('Hide Grill', 'Austin');
    expect(live.count).toBe(1);
  });
});
