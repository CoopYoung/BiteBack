import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, type TestUser } from './helpers';

describe('restaurant review policies', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('stores the profile name, rejects another diner\'s receipt, and blocks other writers', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Dallas');
    created.push(ada, nia);

    const { data: niaReceipt, error: receiptError } = await nia.client
      .from('receipts')
      .insert({
        user_id: nia.id,
        restaurant_name: 'Taco Bell',
        subtotal: 8,
        total: 8,
      })
      .select('id')
      .single();
    expect(receiptError).toBeNull();

    const { error: stolenReceipt } = await ada.client.from('restaurant_reviews').insert({
      user_id: ada.id,
      restaurant_name: 'Taco Bell',
      restaurant_key: 'taco bell',
      rating: 1,
      body: 'Not mine',
      display_name: 'Impersonator',
      receipt_id: niaReceipt?.id,
    });
    expect(stolenReceipt).not.toBeNull();

    const { data: review, error: reviewError } = await ada.client
      .from('restaurant_reviews')
      .insert({
        user_id: ada.id,
        restaurant_name: ' Taco   Bell ',
        restaurant_key: 'wrong key',
        rating: 4,
        body: 'Worth it',
        display_name: 'Impersonator',
      })
      .select('id, display_name, restaurant_key')
      .single();
    expect(reviewError).toBeNull();
    expect(review?.display_name).toBe(ada.username);
    expect(review?.restaurant_key).toBe('taco bell');

    const { data: visible, error: readError } = await nia.client
      .from('restaurant_reviews')
      .select('display_name')
      .eq('id', review?.id ?? '');
    expect(readError).toBeNull();
    expect(visible).toEqual([{ display_name: ada.username }]);

    const { data: rewritten } = await nia.client
      .from('restaurant_reviews')
      .update({ body: 'hacked' })
      .eq('id', review?.id ?? '')
      .select('id');
    expect(rewritten).toEqual([]);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: publicRows, error: publicError } = await anon
      .from('restaurant_reviews')
      .select('id')
      .eq('id', review?.id ?? '');
    expect(publicError).toBeNull();
    expect(publicRows).toEqual([{ id: review?.id }]);

    const { error: anonWrite } = await anon.from('restaurant_reviews').insert({
      user_id: ada.id,
      restaurant_name: 'Anon',
      restaurant_key: 'anon',
      rating: 5,
      body: '',
      display_name: 'Anon',
    });
    expect(anonWrite).not.toBeNull();
  });
});