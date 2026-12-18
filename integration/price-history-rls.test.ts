import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, type TestUser } from './helpers';

describe('item price history policies', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('publishes weekly averages from line items and blocks client writes', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Dallas');
    created.push(ada, nia);

    const { data: receipt, error: receiptError } = await ada.client
      .from('receipts')
      .insert({
        user_id: ada.id,
        restaurant_name: 'Taco Bell',
        location_city: 'Austin',
        subtotal: 9,
        total: 9,
      })
      .select('id')
      .single();
    expect(receiptError).toBeNull();

    const { error: itemsError } = await ada.client.from('line_items').insert([
      { receipt_id: receipt?.id, item_name: ' Taco ', price: 4 },
      { receipt_id: receipt?.id, item_name: 'taco', price: 6 },
    ]);
    expect(itemsError).toBeNull();

    const { data: history, error: readError } = await nia.client
      .from('item_price_history')
      .select('item_name, restaurant_name, city, average_price, sample_count')
      .eq('item_name', 'taco')
      .eq('restaurant_name', 'Taco Bell');
    expect(readError).toBeNull();
    expect(history).toHaveLength(1);
    expect(history?.[0]).toMatchObject({
      item_name: 'taco',
      restaurant_name: 'Taco Bell',
      city: 'Austin',
      sample_count: 2,
    });
    expect(Number(history?.[0]?.average_price)).toBe(5);

    const { error: clientWrite } = await nia.client.from('item_price_history').insert({
      item_name: 'forged',
      restaurant_name: 'Taco Bell',
      city: '',
      week_start: '2026-12-07',
      average_price: 1,
      sample_count: 99,
    });
    expect(clientWrite).not.toBeNull();

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: publicHistory, error: publicError } = await anon
      .from('item_price_history')
      .select('sample_count')
      .eq('item_name', 'taco')
      .eq('restaurant_name', 'Taco Bell');
    expect(publicError).toBeNull();
    expect(publicHistory).toEqual([{ sample_count: 2 }]);
  });
});