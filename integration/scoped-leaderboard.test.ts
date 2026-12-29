import { createClient } from '@supabase/supabase-js';
import {
  fetchScopedDinerLeaderboard,
  fetchScopedRestaurantLeaderboard,
  saveReceipt,
  updateUserProfile,
} from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs as signInTestApi,
  type TestUser,
} from './helpers';

async function saveScored(
  user: TestUser,
  calories: number,
  total: number,
  name: string,
  city: string,
): Promise<string> {
  await signInTestApi(user);
  const id = await createDraftReceipt(user.id);
  await saveReceipt(id, user.id, {
    restaurantName: name,
    subtotal: total,
    total,
    totalCalories: calories,
    locationCity: city,
  });
  return id;
}

describe('scoped leaderboards', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('stores a validated country and copies it onto a saved receipt', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error: bad } = await diner.client.from('users').update({ country: 'USA' }).eq('id', diner.id);
    expect(bad).not.toBeNull();

    await signInTestApi(diner);
    const profile = await updateUserProfile(diner.id, { country: 'us' });
    expect(profile.country).toBe('US');

    const receiptId = await saveScored(diner, 800, 10, `Country ${Date.now()}`, 'Austin');
    const { data: receipt } = await service.from('receipts').select('country, city_key').eq('id', receiptId).single();
    expect(receipt?.country).toBe('US');

    const other = await createTestUser('Austin');
    created.push(other);
    const { data: visible } = await other.client.from('users').select('id, city, country').eq('id', diner.id).single();
    expect(visible?.country).toBe('US');
    const { error: privateRead } = await other.client.from('users').select('bio, country').eq('id', diner.id);
    expect(privateRead).not.toBeNull();
  });

  it('scopes, pages, hides, blocks, and returns the viewer rank', async () => {
    const stamp = Date.now().toString(36);
    const city = `Scope${stamp}`;
    const high = await createTestUser(city);
    const mid = await createTestUser(city);
    const low = await createTestUser(city);
    const away = await createTestUser(`Away${stamp}`);
    created.push(high, mid, low, away);

    for (const user of [high, mid, low, away]) {
      await user.client.from('users').update({ country: user.id === away.id ? 'CA' : 'US' }).eq('id', user.id);
    }

    await saveScored(high, 3000, 10, `High ${stamp}`, city);
    await saveScored(mid, 2000, 10, `Mid ${stamp}`, city);
    await saveScored(low, 1000, 10, `Low ${stamp}`, city);
    await saveScored(away, 4000, 10, `Away ${stamp}`, `Away${stamp}`);

    await signInTestApi(low);
    const cityBoard = await fetchScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'city',
      city,
      country: 'US',
      limit: 50,
      offset: 0,
    });
    expect(cityBoard.entries.map((entry) => entry.user.id)).toEqual([high.id, mid.id, low.id]);
    expect(cityBoard.viewerRank).toBe(3);
    expect(cityBoard.entries[0].user).not.toHaveProperty('bio');

    const page = await fetchScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'city',
      city,
      limit: 1,
      offset: 0,
    });
    expect(page.entries).toHaveLength(1);
    expect(page.entries[0].user.id).toBe(high.id);
    expect(page.viewerRank).toBe(3);

    const countryBoard = await fetchScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'country',
      country: 'US',
      limit: 50,
      offset: 0,
    });
    expect(countryBoard.entries.some((entry) => entry.user.id === away.id)).toBe(false);
    expect(countryBoard.entries.some((entry) => entry.user.id === high.id)).toBe(true);

    const reporters = [await createTestUser(city), await createTestUser(city), await createTestUser(city)];
    created.push(...reporters);
    for (const reporter of reporters) {
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'user',
        target_id: high.id,
        reason: 'spam',
      });
      expect(inserted.error).toBeNull();
    }
    const hiddenBoard = await fetchScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'city',
      city,
      limit: 50,
      offset: 0,
    });
    expect(hiddenBoard.entries.some((entry) => entry.user.id === high.id)).toBe(false);

    const { error: blockError } = await low.client.from('user_blocks').insert({
      blocker_id: low.id,
      blocked_id: mid.id,
    });
    expect(blockError).toBeNull();
    const blockedBoard = await fetchScopedDinerLeaderboard({
      period: 'alltime',
      scope: 'city',
      city,
      limit: 50,
      offset: 0,
    });
    expect(blockedBoard.entries.map((entry) => entry.user.id)).toEqual([low.id]);
    expect(blockedBoard.viewerRank).toBe(1);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const { data: anonRows, error: anonError } = await anon.rpc('list_scoped_diner_leaderboard', {
      p_period: 'alltime',
      p_scope: 'city',
      p_limit: 10,
      p_offset: 0,
      p_country: 'US',
      p_city: city,
    });
    expect(anonError).toBeNull();
    expect((anonRows ?? []).length).toBeGreaterThan(0);
    expect(Object.keys((anonRows ?? [])[0] as Record<string, unknown>).sort()).toEqual(
      ['best_score', 'city', 'country', 'display_name', 'rank', 'total_scans', 'user_id', 'viewer_rank'].sort(),
    );

    const { error: helperError } = await low.client.rpc('set_receipt_country');
    expect(helperError).not.toBeNull();
    const { error: normalizeError } = await anon.rpc('normalize_country_code', { p_country: 'us' });
    expect(normalizeError).not.toBeNull();
  });

  it('ranks restaurants with the sample floor and pages the board', async () => {
    const stamp = Date.now().toString(36);
    const city = `Bitter${stamp}`;
    const diners: TestUser[] = [];
    for (let index = 0; index < 5; index += 1) {
      const diner = await createTestUser(city);
      diners.push(diner);
      created.push(diner);
      await diner.client.from('users').update({ country: 'US' }).eq('id', diner.id);
      await saveScored(diner, 1500, 10, `Crowd ${stamp}`, city);
    }
    const sparse = await createTestUser(city);
    created.push(sparse);
    await sparse.client.from('users').update({ country: 'US' }).eq('id', sparse.id);
    await saveScored(sparse, 1800, 10, `Sparse ${stamp}`, city);

    await signInTestApi(diners[0]);
    const board = await fetchScopedRestaurantLeaderboard({
      period: 'alltime',
      scope: 'city',
      city,
      country: 'US',
      limit: 20,
      offset: 0,
    });
    expect(board.some((row) => row.restaurantName === `Crowd ${stamp}`)).toBe(true);
    expect(board.some((row) => row.restaurantName === `Sparse ${stamp}`)).toBe(false);
    expect(board.every((row) => row.sampleCount >= 5)).toBe(true);

    const first = await fetchScopedRestaurantLeaderboard({
      period: 'alltime',
      scope: 'global',
      limit: 1,
      offset: 0,
    });
    const second = await fetchScopedRestaurantLeaderboard({
      period: 'alltime',
      scope: 'global',
      limit: 1,
      offset: 1,
    });
    expect(first).toHaveLength(1);
    if (second[0]) expect(second[0].rank).toBe(2);

    const weekly = await fetchScopedRestaurantLeaderboard({
      period: 'weekly',
      scope: 'city',
      city,
      limit: 20,
      offset: 0,
    });
    expect(weekly.some((row) => row.restaurantName === `Crowd ${stamp}`)).toBe(true);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const { error } = await anon.rpc('list_scoped_restaurant_leaderboard', {
      p_period: 'alltime',
      p_scope: 'city',
      p_limit: 5,
      p_offset: 0,
      p_city: city,
      p_country: 'US',
    });
    expect(error).toBeNull();
  });

  it('ignores a client-supplied receipt country and derives it from the owner', async () => {
    const diner = await createTestUser('SpoofCity');
    created.push(diner);
    const setCountry = await diner.client.from('users').update({ country: 'US' }).eq('id', diner.id);
    expect(setCountry.error).toBeNull();

    const inserted = await diner.client
      .from('receipts')
      .insert({
        user_id: diner.id,
        restaurant_name: `Spoof ${Date.now()}`,
        location_city: 'SpoofCity',
        country: 'FR',
        subtotal: 10,
        total: 10,
        total_calories: 1000,
        calories_per_dollar: 100,
        value_score: 100,
      })
      .select('id, country')
      .single();
    expect(inserted.error).toBeNull();
    expect(inserted.data?.country).toBe('US');
    const receiptId = inserted.data?.id;
    expect(receiptId).toBeTruthy();

    const updated = await diner.client
      .from('receipts')
      .update({ country: 'FR' })
      .eq('id', receiptId ?? '')
      .select('country')
      .single();
    expect(updated.error).toBeNull();
    expect(updated.data?.country).toBe('US');
  });
});
