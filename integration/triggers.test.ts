import { saveReceipt } from '@/lib/api';
import { addLineItems, createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('receipt triggers', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('recalculates stats, awards badges, and upserts item medians', async () => {
    const user = await createTestUser('Austin');
    created.push(user);
    await useApiAs(user);

    const stamp = Date.now().toString(36);
    const restaurantName = `Trigger Grill ${stamp}`;
    const itemName = `zzq ${stamp}`;
    const receiptId = await createDraftReceipt(user.id, 'file:///draft.jpg');

    const { data: afterDraft } = await user.client
      .from('users')
      .select('total_scans, best_value_score')
      .eq('id', user.id)
      .single();
    expect(Number(afterDraft?.total_scans)).toBe(0);

    await saveReceipt(receiptId, user.id, {
      restaurantName,
      subtotal: 8,
      total: 8,
      totalCalories: 1600,
    });

    const { data: afterSave } = await user.client
      .from('users')
      .select('total_scans, best_value_score')
      .eq('id', user.id)
      .single();
    expect(Number(afterSave?.total_scans)).toBe(1);
    expect(Number(afterSave?.best_value_score)).toBeCloseTo(200, 0);

    const { data: earned } = await user.client
      .from('user_badges')
      .select('badges(name)')
      .eq('user_id', user.id);
    const names = (earned ?? []).map((row) => {
      const badge = row.badges as { name?: string } | { name?: string }[] | null;
      if (Array.isArray(badge)) return badge[0]?.name;
      return badge?.name;
    });
    expect(names).toEqual(expect.arrayContaining(['First Bite', 'Deal Hunter']));
    expect(names).not.toContain('Value Wolf');

    await addLineItems(receiptId, [
      { item_name: itemName, price: 3, quantity: 1 },
      { item_name: ` ${itemName} `, price: 5, quantity: 1 },
    ]);

    const { data: medians, error } = await user.client
      .from('item_medians')
      .select('average_price, sample_count, restaurant_name, city')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(error).toBeNull();
    expect(medians).toHaveLength(1);
    expect(Number(medians?.[0]?.sample_count)).toBe(2);
    expect(Number(medians?.[0]?.average_price)).toBeCloseTo(4, 5);
    expect(medians?.[0]?.city).toBe('');
  });

  it('drops a user\'s scan count when their only scored receipt is deleted', async () => {
    const user = await createTestUser();
    created.push(user);
    await useApiAs(user);

    const receiptId = await createDraftReceipt(user.id, 'file:///draft.jpg');
    await saveReceipt(receiptId, user.id, {
      restaurantName: 'Gone Diner',
      subtotal: 4,
      total: 4,
      totalCalories: 200,
    });

    const { error } = await user.client.from('receipts').delete().eq('id', receiptId);
    expect(error).toBeNull();

    const { data: profile } = await user.client
      .from('users')
      .select('total_scans, best_value_score')
      .eq('id', user.id)
      .single();
    expect(Number(profile?.total_scans)).toBe(0);
    expect(Number(profile?.best_value_score)).toBe(0);
  });

  it('leaves total_scans unchanged when the same receipt is saved again and increments by one for a new receipt', async () => {
    const user = await createTestUser();
    created.push(user);
    await useApiAs(user);

    const firstId = await createDraftReceipt(user.id, 'file:///first.jpg');
    const saved = {
      restaurantName: 'Repeat Diner',
      subtotal: 10,
      total: 10,
      totalCalories: 1000,
    };
    await saveReceipt(firstId, user.id, saved);

    const { data: once } = await user.client
      .from('users')
      .select('total_scans')
      .eq('id', user.id)
      .single();
    expect(Number(once?.total_scans)).toBe(1);

    await saveReceipt(firstId, user.id, {
      ...saved,
      totalCalories: 1200,
    });

    const { data: again } = await user.client
      .from('users')
      .select('total_scans, best_value_score')
      .eq('id', user.id)
      .single();
    expect(Number(again?.total_scans)).toBe(1);
    expect(Number(again?.best_value_score)).toBeCloseTo(120, 0);

    const secondId = await createDraftReceipt(user.id, 'file:///second.jpg');
    await saveReceipt(secondId, user.id, {
      restaurantName: 'Second Diner',
      subtotal: 5,
      total: 5,
      totalCalories: 250,
    });

    const { data: both } = await user.client
      .from('users')
      .select('total_scans')
      .eq('id', user.id)
      .single();
    expect(Number(both?.total_scans)).toBe(2);
  });

  it('keeps an unfinished draft out of stats and crowd prices', async () => {
    const user = await createTestUser('Austin');
    created.push(user);
    await useApiAs(user);

    const stamp = Date.now().toString(36);
    const itemName = `draftitem ${stamp}`;
    const restaurantName = `Draft Grill ${stamp}`;
    const receiptId = await createDraftReceipt(user.id);

    const { error: draftItemError } = await user.client.from('line_items').insert({
      receipt_id: receiptId,
      item_name: itemName,
      price: 4,
    });
    expect(draftItemError).toBeNull();

    const { data: draftMedians, error: medianError } = await user.client
      .from('item_medians')
      .select('sample_count')
      .eq('item_name', itemName.toLowerCase());
    expect(medianError).toBeNull();
    expect(draftMedians ?? []).toEqual([]);

    const { data: draftHistory, error: historyError } = await user.client
      .from('item_price_history')
      .select('sample_count')
      .eq('item_name', itemName.toLowerCase());
    expect(historyError).toBeNull();
    expect(draftHistory ?? []).toEqual([]);

    const { data: profile } = await user.client
      .from('users')
      .select('total_scans, best_value_score')
      .eq('id', user.id)
      .single();
    expect(Number(profile?.total_scans)).toBe(0);
    expect(Number(profile?.best_value_score)).toBe(0);

    const { data: earned } = await user.client
      .from('user_badges')
      .select('badge_id')
      .eq('user_id', user.id);
    expect(earned ?? []).toEqual([]);

    await saveReceipt(receiptId, user.id, {
      restaurantName,
      subtotal: 4,
      total: 4,
      totalCalories: 400,
    });

    const { data: afterSave } = await user.client
      .from('item_medians')
      .select('sample_count, average_price')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(afterSave).toHaveLength(1);
    expect(Number(afterSave?.[0]?.sample_count)).toBe(1);
    expect(Number(afterSave?.[0]?.average_price)).toBe(4);

    const { error: savedItemError } = await user.client.from('line_items').insert({
      receipt_id: receiptId,
      item_name: itemName,
      price: 6,
    });
    expect(savedItemError).toBeNull();

    const { data: medians } = await user.client
      .from('item_medians')
      .select('sample_count, average_price')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(medians).toHaveLength(1);
    expect(Number(medians?.[0]?.sample_count)).toBe(2);
    expect(Number(medians?.[0]?.average_price)).toBe(5);

    const { data: history } = await user.client
      .from('item_price_history')
      .select('sample_count, average_price')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(history).toHaveLength(1);
    expect(Number(history?.[0]?.sample_count)).toBe(2);
    expect(Number(history?.[0]?.average_price)).toBe(5);
  });
});
