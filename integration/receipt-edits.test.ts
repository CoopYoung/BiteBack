import { createClient } from '@supabase/supabase-js';
import { deleteOwnReceipt, replaceReceiptLineItems, saveReceipt } from '@/lib/api';
import { RECEIPT_IMAGE_BUCKET } from '@/lib/receiptImage';
import { saveReceiptImageBytes } from '@/lib/receiptImageStore';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00, 0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08, 0x07,
  0x07, 0x07, 0x09, 0x09, 0x08, 0x0a, 0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c, 0x19, 0x12,
  0x13, 0x0f, 0x14, 0x1d, 0x1a, 0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20, 0x24, 0x2e, 0x27,
  0x20, 0x22, 0x2c, 0x23, 0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30, 0x31, 0x34, 0x34, 0x34,
  0x1f, 0x27, 0x39, 0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34, 0x32, 0xff, 0xc0, 0x00, 0x0b,
  0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00, 0xff, 0xc4, 0x00, 0x14, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x7f, 0xff, 0xd9,
]);

function badgeNames(
  rows: Array<{ badges: { name?: string } | { name?: string }[] | null }> | null
): string[] {
  return (rows ?? []).map((row) => {
    const badge = row.badges;
    if (Array.isArray(badge)) return badge[0]?.name ?? '';
    return badge?.name ?? '';
  });
}

describe('saved receipt edits', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('keeps stats, badges, and crowd prices correct after an edit and a delete', async () => {
    const user = await createTestUser('Austin');
    created.push(user);
    await useApiAs(user);

    const stamp = Date.now().toString(36);
    const itemName = `edititem ${stamp}`;
    const restaurantName = `Edit Grill ${stamp}`;
    const renamed = `Moved Grill ${stamp}`;
    const receiptId = await createDraftReceipt(user.id, 'file:///edit.jpg');

    await saveReceipt(receiptId, user.id, {
      restaurantName,
      subtotal: 8,
      total: 8,
      totalCalories: 1600,
    });

    const { data: ranked } = await user.client
      .from('users')
      .select('total_scans, best_value_score, leaderboard_rank')
      .eq('id', user.id)
      .single();
    expect(Number(ranked?.total_scans)).toBe(1);
    expect(Number(ranked?.best_value_score)).toBeCloseTo(200, 0);
    expect(ranked?.leaderboard_rank).not.toBeNull();

    const { data: earned } = await user.client
      .from('user_badges')
      .select('badges(name)')
      .eq('user_id', user.id);
    expect(badgeNames(earned)).toEqual(expect.arrayContaining(['First Bite', 'Deal Hunter']));

    const { data: inserted, error: insertError } = await user.client
      .from('line_items')
      .insert({ receipt_id: receiptId, item_name: itemName, price: 4, calories: 100 })
      .select('id')
      .single();
    expect(insertError).toBeNull();

    const { error: updateError } = await user.client
      .from('line_items')
      .update({ price: 9, calories: 120 })
      .eq('id', inserted?.id ?? '');
    expect(updateError).toBeNull();

    const { data: editedMedian } = await user.client
      .from('item_medians')
      .select('average_price, sample_count')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(editedMedian).toHaveLength(1);
    expect(Number(editedMedian?.[0]?.sample_count)).toBe(1);
    expect(Number(editedMedian?.[0]?.average_price)).toBe(9);

    const replaced = await replaceReceiptLineItems(receiptId, [
      { item_name: itemName, price: 7, quantity: 1, calories: 80 },
    ]);
    expect(replaced).toHaveLength(1);

    const { data: replacedMedian } = await user.client
      .from('item_medians')
      .select('average_price, sample_count, median_calories')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(Number(replacedMedian?.[0]?.sample_count)).toBe(1);
    expect(Number(replacedMedian?.[0]?.average_price)).toBe(7);
    expect(Number(replacedMedian?.[0]?.median_calories)).toBe(80);

    await saveReceipt(receiptId, user.id, {
      restaurantName: renamed,
      subtotal: 8,
      total: 8,
      totalCalories: 80,
    });

    const { data: afterScore } = await user.client
      .from('users')
      .select('total_scans, best_value_score')
      .eq('id', user.id)
      .single();
    expect(Number(afterScore?.total_scans)).toBe(1);
    expect(Number(afterScore?.best_value_score)).toBeCloseTo(10, 0);

    const { data: afterBadges } = await user.client
      .from('user_badges')
      .select('badges(name)')
      .eq('user_id', user.id);
    const names = badgeNames(afterBadges);
    expect(names).toContain('First Bite');
    expect(names).not.toContain('Deal Hunter');

    const { data: oldMedian } = await user.client
      .from('item_medians')
      .select('id')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', restaurantName);
    expect(oldMedian ?? []).toEqual([]);

    const { data: movedMedian } = await user.client
      .from('item_medians')
      .select('sample_count, average_price')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', renamed);
    expect(movedMedian).toHaveLength(1);
    expect(Number(movedMedian?.[0]?.sample_count)).toBe(1);
    expect(Number(movedMedian?.[0]?.average_price)).toBe(7);

    const { data: movedHistory } = await user.client
      .from('item_price_history')
      .select('sample_count, average_price')
      .eq('item_name', itemName.toLowerCase())
      .eq('restaurant_name', renamed);
    expect(movedHistory).toHaveLength(1);
    expect(Number(movedHistory?.[0]?.sample_count)).toBe(1);
    expect(Number(movedHistory?.[0]?.average_price)).toBe(7);

    const { error: deleteError } = await user.client.from('receipts').delete().eq('id', receiptId);
    expect(deleteError).toBeNull();

    const { data: goneMedian } = await user.client
      .from('item_medians')
      .select('id')
      .eq('item_name', itemName.toLowerCase());
    expect(goneMedian ?? []).toEqual([]);

    const { data: goneHistory } = await user.client
      .from('item_price_history')
      .select('id')
      .eq('item_name', itemName.toLowerCase());
    expect(goneHistory ?? []).toEqual([]);

    const { data: cleared } = await user.client
      .from('users')
      .select('total_scans, best_value_score, leaderboard_rank')
      .eq('id', user.id)
      .single();
    expect(Number(cleared?.total_scans)).toBe(0);
    expect(Number(cleared?.best_value_score)).toBe(0);
    expect(cleared?.leaderboard_rank).toBeNull();

    const { data: leftoverBadges } = await user.client
      .from('user_badges')
      .select('badge_id')
      .eq('user_id', user.id);
    expect(leftoverBadges ?? []).toEqual([]);
  });

  it('lets only the owner change a saved receipt, its items, and its photo', async () => {
    const owner = await createTestUser();
    const stranger = await createTestUser();
    created.push(owner, stranger);
    await useApiAs(owner);

    const stamp = Date.now().toString(36);
    const itemName = `lockitem ${stamp}`;
    const receiptId = await createDraftReceipt(owner.id);
    const path = await saveReceiptImageBytes(owner.id, receiptId, new Uint8Array(JPEG).buffer, 'jpg');
    await saveReceipt(receiptId, owner.id, {
      restaurantName: `Locked Grill ${stamp}`,
      subtotal: 5,
      total: 5,
      totalCalories: 250,
    });
    const { data: item, error: itemError } = await owner.client
      .from('line_items')
      .insert({ receipt_id: receiptId, item_name: itemName, price: 5 })
      .select('id')
      .single();
    expect(itemError).toBeNull();

    const { data: strangerUpdate } = await stranger.client
      .from('receipts')
      .update({ restaurant_name: 'Stolen' })
      .eq('id', receiptId)
      .select('id');
    expect(strangerUpdate ?? []).toEqual([]);

    const { data: strangerDelete } = await stranger.client
      .from('receipts')
      .delete()
      .eq('id', receiptId)
      .select('id');
    expect(strangerDelete ?? []).toEqual([]);

    const { data: strangerItem } = await stranger.client
      .from('line_items')
      .update({ price: 1 })
      .eq('id', item?.id ?? '')
      .select('id');
    expect(strangerItem ?? []).toEqual([]);

    const { data: strangerItemDelete } = await stranger.client
      .from('line_items')
      .delete()
      .eq('id', item?.id ?? '')
      .select('id');
    expect(strangerItemDelete ?? []).toEqual([]);

    await useApiAs(stranger);
    await expect(
      replaceReceiptLineItems(receiptId, [{ item_name: 'Stolen', price: 1, quantity: 1 }])
    ).rejects.toThrow(/not allowed/);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: anonDelete } = await anon.from('receipts').delete().eq('id', receiptId).select('id');
    expect(anonDelete ?? []).toEqual([]);
    const { error: anonReplace } = await anon.rpc('replace_receipt_line_items', {
      p_receipt_id: receiptId,
      p_items: [],
    });
    expect(anonReplace).not.toBeNull();

    await useApiAs(owner);
    const { data: still } = await owner.client
      .from('receipts')
      .select('restaurant_name')
      .eq('id', receiptId)
      .single();
    expect(still?.restaurant_name).toBe(`Locked Grill ${stamp}`);

    const { data: stillItem } = await owner.client
      .from('line_items')
      .select('price')
      .eq('id', item?.id ?? '')
      .single();
    expect(Number(stillItem?.price)).toBe(5);

    await deleteOwnReceipt(receiptId);

    const { data: gone } = await owner.client.from('receipts').select('id').eq('id', receiptId);
    expect(gone).toEqual([]);
    const { data: folder } = await service.storage.from(RECEIPT_IMAGE_BUCKET).list(`${owner.id}/${receiptId}`);
    expect(folder ?? []).toEqual([]);
    expect(path.endsWith('/original.jpg')).toBe(true);

    const { data: crowd } = await owner.client
      .from('item_medians')
      .select('id')
      .eq('item_name', itemName.toLowerCase());
    expect(crowd ?? []).toEqual([]);
  });
});
