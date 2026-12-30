import { replaceReceiptLineItems, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import { createTestUser, removeUser, signOutApi, useApiAs, type TestUser } from './helpers';

describe('receipt scan accuracy saves', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('keeps free items and leaves them out of price medians', async () => {
    const user = await createTestUser('Callaway');
    created.push(user);
    await useApiAs(user);

    const stamp = Date.now().toString(36);
    const restaurantName = `Whataburger ${stamp}`;
    const paidName = `taquito ${stamp}`;
    const freeName = `picante ${stamp}`;
    const receiptId = await createDraftReceipt(user.id, 'file:///free.jpg');

    await saveReceipt(receiptId, user.id, {
      restaurantName,
      subtotal: 7.58,
      tax: 0.68,
      total: 8.26,
      totalCalories: 400,
      receiptDate: '2023-02-04',
    });

    const saved = await replaceReceiptLineItems(receiptId, [
      { item_name: paidName, price: 7.58, quantity: 1, calories: 380 },
      { item_name: freeName, price: 0, quantity: 5, calories: 15 },
    ]);
    expect(saved.map((row) => row.item_name.toLowerCase()).sort()).toEqual(
      [freeName, paidName].sort(),
    );
    expect(saved.some((row) => Number(row.price) === 0)).toBe(true);

    const { data: items } = await user.client
      .from('line_items')
      .select('item_name, price, quantity')
      .eq('receipt_id', receiptId);
    expect(items).toHaveLength(2);

    const { data: paidMedian } = await user.client
      .from('item_medians')
      .select('average_price, sample_count')
      .eq('item_name', paidName)
      .eq('restaurant_name', restaurantName);
    expect(paidMedian).toHaveLength(1);
    expect(Number(paidMedian?.[0]?.average_price)).toBeCloseTo(7.58, 2);

    const { data: freeMedian } = await user.client
      .from('item_medians')
      .select('average_price, sample_count')
      .eq('item_name', freeName)
      .eq('restaurant_name', restaurantName);
    expect(freeMedian ?? []).toHaveLength(0);
  });

  it('saves a discounted receipt total with the original item prices', async () => {
    const user = await createTestUser('Austin');
    created.push(user);
    await useApiAs(user);

    const receiptId = await createDraftReceipt(user.id, 'file:///discount.jpg');
    const saved = await saveReceipt(receiptId, user.id, {
      restaurantName: 'Discount Grill',
      subtotal: 20,
      tax: 1.6,
      total: 16.6,
      totalCalories: 900,
      receiptDate: '2026-12-20',
    });
    expect(Number(saved.total)).toBeCloseTo(16.6, 2);

    const items = await replaceReceiptLineItems(receiptId, [
      { item_name: 'Pasta', price: 16, quantity: 1, calories: 600 },
      { item_name: 'Salad', price: 9, quantity: 1, calories: 300 },
    ]);
    expect(items).toHaveLength(2);
    expect(items.every((row) => Number(row.price) > 0)).toBe(true);
  });

  it('saves a receipt older than one year', async () => {
    const user = await createTestUser('Callaway');
    created.push(user);
    await useApiAs(user);

    const receiptId = await createDraftReceipt(user.id, 'file:///old.jpg');
    const saved = await saveReceipt(receiptId, user.id, {
      restaurantName: 'Whataburger',
      subtotal: 9.77,
      tax: 0.68,
      total: 10.45,
      totalCalories: 620,
      receiptDate: '2023-02-04',
    });
    expect(saved.receipt_date).toBe('2023-02-04');
    expect(Number(saved.total)).toBeCloseTo(10.45, 2);
  });
});
