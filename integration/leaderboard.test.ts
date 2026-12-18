import { createClient } from '@supabase/supabase-js';
import { fetchLeaderboard, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

const PUBLIC_COLUMNS = ['best_score', 'city', 'display_name', 'rank', 'total_scans', 'user_id'];

interface RankRow {
  id: string;
  leaderboard_rank: number | null;
  updated_at: string;
  total_scans: number;
  best_value_score: number;
}

async function rankSnapshot(): Promise<Map<string, RankRow>> {
  const { data, error } = await service
    .from('users')
    .select('id, leaderboard_rank, updated_at, total_scans, best_value_score');
  if (error) throw new Error(error.message);
  const rows = new Map<string, RankRow>();
  for (const row of data ?? []) {
    rows.set(row.id as string, row as RankRow);
  }
  return rows;
}

function expectOthersUnchanged(
  before: Map<string, RankRow>,
  after: Map<string, RankRow>,
  actorId: string,
) {
  for (const [id, row] of before) {
    if (id === actorId) continue;
    const next = after.get(id);
    expect(next?.leaderboard_rank).toEqual(row.leaderboard_rank);
    expect(next?.updated_at).toEqual(row.updated_at);
    expect(Number(next?.total_scans)).toBe(Number(row.total_scans));
    expect(Number(next?.best_value_score)).toBe(Number(row.best_value_score));
  }
}

async function saveScored(
  user: TestUser,
  calories: number,
  total: number,
  name: string,
): Promise<string> {
  await useApiAs(user);
  const id = await createDraftReceipt(user.id);
  await saveReceipt(id, user.id, {
    restaurantName: name,
    subtotal: total,
    total,
    totalCalories: calories,
  });
  return id;
}

describe('leaderboard ranks', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('computes rank after insert, edit, and delete without rewriting other users', async () => {
    const stamp = Date.now().toString(36);
    const city = `Rank${stamp}`;
    const keeper = await createTestUser(city);
    const actor = await createTestUser(city);
    created.push(keeper, actor);

    await saveScored(keeper, 1000, 10, `Keeper ${stamp}`);
    const { error: profileError } = await actor.client.from('users').update({
      bio: 'secret bio',
      is_premium: true,
      dietary_preferences: { vegan: true, vegetarian: false, keto: false, allergies: [] },
    }).eq('id', actor.id);
    expect(profileError).toBeNull();

    const beforeInsert = await rankSnapshot();
    const receiptId = await saveScored(actor, 2000, 10, `Actor ${stamp}`);
    const afterInsert = await rankSnapshot();
    expectOthersUnchanged(beforeInsert, afterInsert, actor.id);

    const { data: stored } = await service
      .from('users')
      .select('leaderboard_rank, total_scans, best_value_score')
      .eq('id', actor.id)
      .single();
    expect(stored?.leaderboard_rank).toBeNull();
    expect(Number(stored?.total_scans)).toBe(1);
    expect(Number(stored?.best_value_score)).toBeCloseTo(200, 0);

    await useApiAs(actor);
    const inserted = await fetchLeaderboard('alltime', 50, city, 0);
    expect(inserted.map((entry) => entry.user.id)).toEqual([actor.id, keeper.id]);
    expect(inserted.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(inserted[0].best_score).toBeCloseTo(200, 0);
    expect(inserted[0].total_scans).toBe(1);
    expect(inserted[0].user).not.toHaveProperty('bio');
    expect(inserted[0].user).not.toHaveProperty('is_premium');

    const beforeEdit = await rankSnapshot();
    await saveReceipt(receiptId, actor.id, {
      restaurantName: `Actor ${stamp}`,
      subtotal: 10,
      total: 10,
      totalCalories: 400,
    });
    expectOthersUnchanged(beforeEdit, await rankSnapshot(), actor.id);

    const edited = await fetchLeaderboard('alltime', 50, city, 0);
    expect(edited.map((entry) => entry.user.id)).toEqual([keeper.id, actor.id]);
    expect(edited.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(edited[1].best_score).toBeCloseTo(40, 0);
    expect(edited[1].total_scans).toBe(1);

    const beforeDelete = await rankSnapshot();
    const { error: deleteError } = await actor.client.from('receipts').delete().eq('id', receiptId);
    expect(deleteError).toBeNull();
    expectOthersUnchanged(beforeDelete, await rankSnapshot(), actor.id);

    const deleted = await fetchLeaderboard('alltime', 50, city, 0);
    expect(deleted.map((entry) => entry.user.id)).toEqual([keeper.id]);
    expect(deleted[0].rank).toBe(1);

    const { data: cleared } = await service
      .from('users')
      .select('total_scans, leaderboard_rank')
      .eq('id', actor.id)
      .single();
    expect(Number(cleared?.total_scans)).toBe(0);
    expect(cleared?.leaderboard_rank).toBeNull();

    await createDraftReceipt(actor.id);
    const afterDraft = await fetchLeaderboard('alltime', 50, city, 0);
    expect(afterDraft.map((entry) => entry.user.id)).toEqual([keeper.id]);
    const { data: stillClear } = await service
      .from('users')
      .select('total_scans')
      .eq('id', actor.id)
      .single();
    expect(Number(stillClear?.total_scans)).toBe(0);

    const { error: refreshError } = await actor.client.rpc('refresh_leaderboard_ranks');
    expect(refreshError).toBeNull();
    expectOthersUnchanged(beforeDelete, await rankSnapshot(), actor.id);
  });

  it('ranks the weekly board by receipts from the last 7 days', async () => {
    const stamp = Date.now().toString(36);
    const city = `Week${stamp}`;
    const older = await createTestUser(city);
    const recent = await createTestUser(city);
    created.push(older, recent);

    const oldId = await saveScored(older, 5000, 10, `Old ${stamp}`);
    const oldAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const { error: backdateError } = await older.client
      .from('receipts')
      .update({ created_at: oldAt })
      .eq('id', oldId);
    expect(backdateError).toBeNull();

    const recentId = await saveScored(recent, 400, 10, `Recent ${stamp}`);

    await useApiAs(recent);
    const weekly = await fetchLeaderboard('weekly', 50, city, 0);
    expect(weekly.map((entry) => entry.user.id)).toEqual([recent.id]);
    expect(weekly[0].rank).toBe(1);
    expect(weekly[0].best_score).toBeCloseTo(40, 0);
    expect(weekly[0].total_scans).toBe(1);

    const allTime = await fetchLeaderboard('alltime', 50, city, 0);
    expect(allTime.map((entry) => entry.user.id)).toEqual([older.id, recent.id]);
    expect(allTime[0].best_score).toBeCloseTo(500, 0);
    expect(allTime[1].best_score).toBeCloseTo(40, 0);

    await saveReceipt(recentId, recent.id, {
      restaurantName: `Recent ${stamp}`,
      subtotal: 10,
      total: 10,
      totalCalories: 800,
    });
    const afterEdit = await fetchLeaderboard('weekly', 50, city, 0);
    expect(afterEdit[0].user.id).toBe(recent.id);
    expect(afterEdit[0].best_score).toBeCloseTo(80, 0);
    expect(afterEdit[0].total_scans).toBe(1);

    const secondId = await saveScored(recent, 200, 10, `Also ${stamp}`);
    const two = await fetchLeaderboard('weekly', 50, city, 0);
    expect(two[0].total_scans).toBe(2);
    expect(two[0].best_score).toBeCloseTo(80, 0);

    const { error: deleteRecent } = await recent.client.from('receipts').delete().eq('id', recentId);
    expect(deleteRecent).toBeNull();
    const oneLeft = await fetchLeaderboard('weekly', 50, city, 0);
    expect(oneLeft[0].best_score).toBeCloseTo(20, 0);
    expect(oneLeft[0].total_scans).toBe(1);

    const { error: deleteSecond } = await recent.client.from('receipts').delete().eq('id', secondId);
    expect(deleteSecond).toBeNull();
    const none = await fetchLeaderboard('weekly', 50, city, 0);
    expect(none).toEqual([]);

    const stillAllTime = await fetchLeaderboard('alltime', 50, city, 0);
    expect(stillAllTime.map((entry) => entry.user.id)).toEqual([older.id]);
    expect(stillAllTime[0].best_score).toBeCloseTo(500, 0);

    await useApiAs(older);
    await saveReceipt(oldId, older.id, {
      restaurantName: `Old ${stamp}`,
      subtotal: 10,
      total: 10,
      totalCalories: 100,
    });
    const weeklyAfterOldEdit = await fetchLeaderboard('weekly', 50, city, 0);
    expect(weeklyAfterOldEdit).toEqual([]);
    const allTimeAfterOldEdit = await fetchLeaderboard('alltime', 50, city, 0);
    expect(allTimeAfterOldEdit[0].best_score).toBeCloseTo(10, 0);
  });

  it('returns only public columns and pages within the filtered board', async () => {
    const stamp = Date.now().toString(36);
    const city = `Page${stamp}`;
    const high = await createTestUser(city);
    const mid = await createTestUser(city);
    const low = await createTestUser(city);
    const elsewhere = await createTestUser(`Other${stamp}`);
    created.push(high, mid, low, elsewhere);

    await saveScored(high, 3000, 10, `High ${stamp}`);
    await saveScored(mid, 2000, 10, `Mid ${stamp}`);
    await saveScored(low, 1000, 10, `Low ${stamp}`);
    await saveScored(elsewhere, 9000, 10, `Away ${stamp}`);

    const { error: secretError } = await high.client.from('users').update({
      bio: `secret ${stamp}`,
      is_premium: true,
    }).eq('id', high.id);
    expect(secretError).toBeNull();

    await useApiAs(low);
    const first = await fetchLeaderboard('alltime', 1, city, 0);
    const second = await fetchLeaderboard('alltime', 1, city, 1);
    const third = await fetchLeaderboard('alltime', 2, city, 1);
    const past = await fetchLeaderboard('alltime', 1, city, 3);

    expect(first).toHaveLength(1);
    expect(first[0].rank).toBe(1);
    expect(first[0].user.id).toBe(high.id);
    expect(second[0].rank).toBe(2);
    expect(second[0].user.id).toBe(mid.id);
    expect(third.map((entry) => entry.rank)).toEqual([2, 3]);
    expect(third.map((entry) => entry.user.id)).toEqual([mid.id, low.id]);
    expect(past).toEqual([]);
    const clamped = await fetchLeaderboard('alltime', 0, city, 0);
    expect(clamped).toHaveLength(1);
    expect(clamped[0].rank).toBe(1);

    const cityBoard = await fetchLeaderboard('alltime', 50, city, 0);
    expect(cityBoard.some((entry) => entry.user.id === elsewhere.id)).toBe(false);

    const { data, error } = await low.client.rpc('list_leaderboard', {
      p_period: 'alltime',
      p_city: city,
      p_limit: 1,
      p_offset: 0,
    });
    expect(error).toBeNull();
    const row = (data ?? [])[0] as Record<string, unknown>;
    expect(Object.keys(row).sort()).toEqual(PUBLIC_COLUMNS);
    expect(JSON.stringify(row)).not.toContain(`secret ${stamp}`);
    expect(row).not.toHaveProperty('bio');
    expect(row).not.toHaveProperty('is_premium');
    expect(row).not.toHaveProperty('dietary_preferences');

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const { data: anonRows, error: anonError } = await anon.rpc('list_leaderboard', {
      p_period: 'alltime',
      p_city: city,
      p_limit: 50,
      p_offset: 0,
    });
    expect(anonError).toBeNull();
    expect(anonRows).toHaveLength(3);
    expect(Object.keys((anonRows ?? [])[0] as Record<string, unknown>).sort()).toEqual(PUBLIC_COLUMNS);

    const tiedCity = `Tie${stamp}`;
    const left = await createTestUser(tiedCity);
    created.push(left);
    const right = await createTestUser(tiedCity);
    created.push(right);
    await saveScored(left, 1500, 10, `Left ${stamp}`);
    await saveScored(right, 1500, 10, `Right ${stamp}`);
    const tied = await fetchLeaderboard('alltime', 10, tiedCity, 0);
    const [firstId, secondId] = [left.id, right.id].sort();
    expect(tied.map((entry) => entry.user.id)).toEqual([firstId, secondId]);
    expect(tied.map((entry) => entry.rank)).toEqual([1, 2]);
    expect(tied[0].best_score).toBeCloseTo(150, 0);
  });
});
