import { fetchLeaderboard, fetchRecentReceipts, fetchReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('row level security', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets a signed-in user read the leaderboard, not someone else\'s receipts', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('New York');
    created.push(ada, nia);

    const { data: receipt, error: insertError } = await ada.client
      .from('receipts')
      .insert({
        user_id: ada.id,
        restaurant_name: 'Private Tacos',
        subtotal: 5,
        total: 5,
        total_calories: 500,
        calories_per_dollar: 100,
      })
      .select('id')
      .single();
    expect(insertError).toBeNull();
    const receiptId = receipt?.id as string;

    const { data: stolen } = await nia.client
      .from('receipts')
      .select('id')
      .eq('id', receiptId);
    expect(stolen).toEqual([]);

    const { data: blockedInsert, error: insertOther } = await nia.client
      .from('receipts')
      .insert({
        user_id: ada.id,
        restaurant_name: 'Forged',
        subtotal: 1,
        total: 1,
      })
      .select('id');
    expect(insertOther).not.toBeNull();
    expect(blockedInsert).toBeNull();

    const { data: renamed } = await nia.client
      .from('users')
      .update({ display_name: 'hacked' })
      .eq('id', ada.id)
      .select('id');
    expect(renamed).toEqual([]);

    const { data: adaRow } = await ada.client
      .from('users')
      .select('display_name')
      .eq('id', ada.id)
      .single();
    expect(adaRow?.display_name).toBe(ada.username);

    await useApiAs(nia);
    const board = await fetchLeaderboard('alltime', 50);
    expect(board.some((entry) => entry.user.id === ada.id)).toBe(true);
    expect(board.some((entry) => entry.user.display_name === 'Ada Austin')).toBe(true);

    const cityBoard = await fetchLeaderboard('alltime', 50, 'Austin');
    expect(cityBoard.some((entry) => entry.user.id === ada.id)).toBe(true);
    expect(cityBoard.some((entry) => entry.user.id === nia.id)).toBe(false);

    const ownReceipts = await fetchRecentReceipts(nia.id);
    expect(ownReceipts.some((row) => row.id === receiptId)).toBe(false);

    await expect(fetchReceipt(receiptId)).rejects.toThrow('Failed to fetch receipt');
  });

  it('lets anonymous clients read badges and blocks anonymous writes', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const anonClient = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const { data: badges, error } = await anonClient.from('badges').select('name');
    expect(error).toBeNull();
    expect(badges?.map((badge) => badge.name)).toEqual(
      expect.arrayContaining(['First Bite', 'Deal Hunter', 'Value Wolf'])
    );

    const { error: writeError } = await anonClient.from('receipts').insert({
      user_id: '11111111-1111-4111-8111-111111111111',
      restaurant_name: 'Anon',
      subtotal: 1,
      total: 1,
    });
    expect(writeError).not.toBeNull();
  });
});
