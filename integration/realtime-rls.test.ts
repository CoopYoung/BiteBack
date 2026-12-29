import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, type TestUser } from './helpers';

describe('receipt realtime policies', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('hides receipt contents from anon and other diners, and keeps public reads', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Dallas');
    created.push(ada, nia);

    const { data: receipt, error: receiptError } = await ada.client
      .from('receipts')
      .insert({
        user_id: ada.id,
        restaurant_name: 'Private Tacos',
        subtotal: 8,
        total: 8,
        total_calories: 800,
        raw_ocr_text: 'secret ocr',
        location_lat: 30.27,
        location_lng: -97.74,
      })
      .select('id')
      .single();
    expect(receiptError).toBeNull();
    const receiptId = receipt?.id as string;

    const { error: itemError } = await ada.client.from('line_items').insert({
      receipt_id: receiptId,
      item_name: 'Taco',
      price: 3,
    });
    expect(itemError).toBeNull();

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const { data: anonReceipts, error: anonReceiptError } = await anon
      .from('receipts')
      .select('id, raw_ocr_text, location_lat');
    expect(anonReceiptError).not.toBeNull();
    expect(anonReceipts ?? []).toEqual([]);

    const { data: anonItems, error: anonItemError } = await anon.from('line_items').select('id');
    expect(anonItemError).not.toBeNull();
    expect(anonItems ?? []).toEqual([]);

    const { data: stolen } = await nia.client
      .from('receipts')
      .select('raw_ocr_text')
      .eq('id', receiptId);
    expect(stolen).toEqual([]);

    const { data: own, error: ownError } = await ada.client
      .from('receipts')
      .select('raw_ocr_text')
      .eq('id', receiptId)
      .single();
    expect(ownError).toBeNull();
    expect(own?.raw_ocr_text).toBe('secret ocr');

    const { data: profiles, error: profileError } = await anon
      .from('users')
      .select('id')
      .eq('id', ada.id);
    expect(profileError).toBeNull();
    expect(profiles).toEqual([{ id: ada.id }]);

    const { error: postError } = await anon.from('posts').select('id');
    expect(postError).toBeNull();

    const { data: badges, error: badgeError } = await anon.from('badges').select('name');
    expect(badgeError).toBeNull();
    expect((badges ?? []).length).toBeGreaterThan(0);
  });
});