import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('community post scores', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('snapshots the author score and hides the receipt', async () => {
    const diner = await createTestUser('Austin');
    const stranger = await createTestUser('Chicago');
    created.push(diner, stranger);
    await useApiAs(diner);

    const receiptId = await createDraftReceipt(diner.id, 'file:///private.jpg');
    await saveReceipt(receiptId, diner.id, {
      restaurantName: 'Private Tacos',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });

    const { data: posted, error } = await diner.client
      .from('posts')
      .insert({
        user_id: diner.id,
        receipt_id: receiptId,
        caption: 'Shared a score',
        calories_per_dollar: 1,
      })
      .select('calories_per_dollar')
      .single();
    expect(error).toBeNull();
    expect(Number(posted?.calories_per_dollar)).toBe(50);

    const { data: seen, error: readError } = await stranger.client
      .from('posts')
      .select('caption, calories_per_dollar')
      .eq('user_id', diner.id);
    expect(readError).toBeNull();
    const shared = (seen ?? []).find((row) => row.caption === 'Shared a score');
    expect(shared?.caption).toBe('Shared a score');
    expect(Number(shared?.calories_per_dollar)).toBe(50);

    const { data: hidden } = await stranger.client
      .from('receipts')
      .select('id')
      .eq('id', receiptId);
    expect(hidden).toEqual([]);

    const { data: bare, error: bareError } = await diner.client
      .from('posts')
      .insert({
        user_id: diner.id,
        caption: 'No receipt',
        calories_per_dollar: 999,
      })
      .select('calories_per_dollar')
      .single();
    expect(bareError).toBeNull();
    expect(bare?.calories_per_dollar).toBeNull();
  });
});
