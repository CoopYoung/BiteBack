import { createClient } from '@supabase/supabase-js';
import {
  fetchItemRatingSummaries,
  fetchReceiptRatings,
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
  items: Array<{ item_name: string; price: number; quantity: number; calories: number }> = [],
): Promise<{ receiptId: string; itemIds: string[] }> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: 800,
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

describe('meal ratings', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the owner rate a saved receipt and ignores client-supplied keys', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    const { receiptId, itemIds } = await saveScoredReceipt(ada, 'Rating Grill', 'Austin', [
      { item_name: '  Chicken Taco ', price: 4, quantity: 1, calories: 400 },
    ]);

    const { error: spoof } = await ada.client.from('meal_ratings').insert({
      user_id: ada.id,
      receipt_id: receiptId,
      restaurant_key: 'not-this',
      city_key: 'dallas',
      item_key: 'wrong',
      taste: 5,
    });
    expect(spoof).toBeNull();

    const { data: meal } = await ada.client
      .from('meal_ratings')
      .select('restaurant_key, city_key, item_key, taste')
      .eq('receipt_id', receiptId)
      .is('line_item_id', null)
      .single();
    expect(meal).toEqual({
      restaurant_key: 'rating grill',
      city_key: 'austin',
      item_key: null,
      taste: 5,
    });

    await useApiAs(ada);
    const itemRating = await saveMealRating({
      userId: ada.id,
      receiptId,
      lineItemId: itemIds[0],
      taste: 4,
      quality: 5,
    });
    expect(itemRating.item_key).toBe('chicken taco');
    expect(itemRating.restaurant_key).toBe('rating grill');

    const mine = await fetchReceiptRatings(receiptId, ada.id);
    expect(mine).toHaveLength(2);
  });

  it('rejects another diner, a draft, and a second meal rating for the same receipt', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Dallas');
    created.push(ada, nia);
    const { receiptId } = await saveScoredReceipt(ada, 'Owner Grill', 'Austin');

    const stolen = await nia.client.from('meal_ratings').insert({
      user_id: nia.id,
      receipt_id: receiptId,
      taste: 1,
    });
    expect(stolen.error?.message).toMatch(/own receipt/);

    await useApiAs(ada);
    const draftId = await createDraftReceipt(ada.id, 'file:///draft.jpg');
    const draft = await ada.client.from('meal_ratings').insert({
      user_id: ada.id,
      receipt_id: draftId,
      taste: 3,
    });
    expect(draft.error?.message).toMatch(/Save the receipt/);

    const first = await ada.client.from('meal_ratings').insert({
      user_id: ada.id,
      receipt_id: receiptId,
      taste: 4,
    });
    expect(first.error).toBeNull();
    const duplicate = await ada.client.from('meal_ratings').insert({
      user_id: ada.id,
      receipt_id: receiptId,
      quality: 5,
    });
    expect(duplicate.error).not.toBeNull();
  });

  it('hides individual rows from other diners and aggregates without hidden or blocked authors', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    const sam = await createTestUser('Austin');
    created.push(ada, nia, sam);

    const adaMeal = await saveScoredReceipt(ada, 'Chipotle', 'Austin', [
      { item_name: 'Bowl', price: 8, quantity: 1, calories: 700 },
    ]);
    const niaMeal = await saveScoredReceipt(nia, 'CHIPOTLE ', 'Austin', [
      { item_name: 'bowl', price: 9, quantity: 1, calories: 720 },
    ]);
    const samMeal = await saveScoredReceipt(sam, 'Chipotle', 'Austin');

    expect(
      (
        await ada.client.from('meal_ratings').insert({
          user_id: ada.id,
          receipt_id: adaMeal.receiptId,
          taste: 5,
          quality: 4,
          portion: 5,
          would_order_again: true,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await ada.client.from('meal_ratings').insert({
          user_id: ada.id,
          receipt_id: adaMeal.receiptId,
          line_item_id: adaMeal.itemIds[0],
          taste: 5,
          quality: 5,
          portion: 4,
          would_order_again: true,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await nia.client.from('meal_ratings').insert({
          user_id: nia.id,
          receipt_id: niaMeal.receiptId,
          taste: 3,
          quality: 3,
          portion: 3,
          would_order_again: false,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await nia.client.from('meal_ratings').insert({
          user_id: nia.id,
          receipt_id: niaMeal.receiptId,
          line_item_id: niaMeal.itemIds[0],
          taste: 3,
          quality: 3,
          portion: 3,
          would_order_again: false,
        })
      ).error,
    ).toBeNull();
    expect(
      (
        await sam.client.from('meal_ratings').insert({
          user_id: sam.id,
          receipt_id: samMeal.receiptId,
          taste: 1,
          quality: 1,
          portion: 1,
          would_order_again: false,
        })
      ).error,
    ).toBeNull();

    const hiddenRead = await nia.client.from('meal_ratings').select('id, taste, note');
    expect(hiddenRead.error).toBeNull();
    expect(hiddenRead.data?.every((row) => row.id)).toBeTruthy();
    expect((hiddenRead.data ?? []).some((row) => row.taste === 5)).toBe(false);

    const anon = anonClient();
    const anonRead = await anon.from('meal_ratings').select('id');
    expect(anonRead.data ?? []).toEqual([]);

    await useApiAs(ada);
    const summary = await fetchRestaurantRatingSummary('Chipotle', 'Austin');
    expect(summary.count).toBe(5);
    expect(summary.avgTaste).toBe(3.4);
    expect(summary.wouldOrderAgainPct).toBe(40);

    const items = await fetchItemRatingSummaries('Chipotle', 'Austin');
    expect(items).toHaveLength(1);
    expect(items[0]?.itemKey).toBe('bowl');
    expect(items[0]?.count).toBe(2);
    expect(items[0]?.avgTaste).toBe(4);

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

    const afterHide = await fetchRestaurantRatingSummary('Chipotle', 'Austin');
    expect(afterHide.count).toBe(4);
    expect(afterHide.avgTaste).toBe(4);

    const { error: blockError } = await ada.client.from('user_blocks').insert({
      blocker_id: ada.id,
      blocked_id: nia.id,
    });
    expect(blockError).toBeNull();

    const afterBlock = await fetchRestaurantRatingSummary('Chipotle', 'Austin');
    expect(afterBlock.count).toBe(2);
    expect(afterBlock.avgTaste).toBe(5);

    await useApiAs(nia);
    const niaSummary = await fetchRestaurantRatingSummary('Chipotle', 'Austin');
    expect(niaSummary.count).toBe(4);
  });

  it('rejects the thirty-first rating insert in an hour', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    const meals: string[] = [];
    for (let index = 0; index < 31; index += 1) {
      const saved = await saveScoredReceipt(ada, `Rate Cap ${index}`, 'Austin');
      meals.push(saved.receiptId);
    }

    for (let index = 0; index < 30; index += 1) {
      const { error } = await ada.client.from('meal_ratings').insert({
        user_id: ada.id,
        receipt_id: meals[index],
        taste: 4,
      });
      expect(error).toBeNull();
    }

    const { error: blocked } = await ada.client.from('meal_ratings').insert({
      user_id: ada.id,
      receipt_id: meals[30],
      taste: 4,
    });
    expect(blocked?.message).toMatch(/Too many writes/);
  });
});
