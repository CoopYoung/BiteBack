import { createClient } from '@supabase/supabase-js';
import {
  deleteCityEditorPick,
  fetchCityEditorPicks,
  fetchCityProgress,
  hideContentTarget,
  saveCityEditorPick,
  saveReceipt,
} from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

function anonClient() {
  return createClient(
    process.env.EXPO_PUBLIC_SUPABASE_URL as string,
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function saveScoredReceipt(
  user: TestUser,
  restaurant: string,
  city: string,
  calories: number,
  backed = true,
): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: calories,
    locationCity: city,
  });
  if (backed) {
    const { error } = await service
      .from('receipts')
      .update({ score_backed: true })
      .eq('id', receiptId);
    if (error) throw new Error(error.message);
  }
  return receiptId;
}

describe('city cold start', () => {
  const users: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    while (users.length > 0) {
      const user = users.pop();
      if (user) await removeUser(user.id);
    }
  });

  it('counts visible backed scans and ignores hidden, blocked, unbacked, and drafts', async () => {
    const city = `Sparse${Date.now().toString(36)}`;
    const viewer = await createTestUser(city);
    const hidden = await createTestUser(city);
    const blocked = await createTestUser(city);
    const peer = await createTestUser(city);
    const moderator = await createTestUser(city);
    users.push(viewer, hidden, blocked, peer, moderator);

    await saveScoredReceipt(viewer, 'Corner Cafe', city, 800, true);
    await saveScoredReceipt(peer, 'Corner Cafe', city, 700, false);
    await saveScoredReceipt(hidden, 'Corner Cafe', city, 900, true);
    await saveScoredReceipt(blocked, 'Corner Cafe', city, 850, true);
    await useApiAs(viewer);
    const draftId = await createDraftReceipt(viewer.id, 'file:///draft.jpg');
    expect(draftId).toBeTruthy();

    const { error: roleError } = await service.from('user_roles').insert({
      user_id: moderator.id,
      role: 'moderator',
    });
    if (roleError) throw new Error(roleError.message);
    await useApiAs(moderator);
    await hideContentTarget('user', hidden.id);
    await useApiAs(viewer);

    const { error: blockError } = await viewer.client.from('user_blocks').insert({
      blocker_id: viewer.id,
      blocked_id: blocked.id,
    });
    if (blockError) throw new Error(blockError.message);

    const progress = await fetchCityProgress(city);
    expect(progress.scanCount).toBe(2);
    expect(progress.backedScanCount).toBe(1);
    expect(progress.unbackedScanCount).toBe(1);
    expect(progress.dinerCount).toBe(2);
    expect(progress.goAvoidUnlocked).toBe(false);
    expect(progress.scansNeeded).toBe(4);
    expect(progress.sparse).toBe(true);
    expect(JSON.stringify(progress)).not.toMatch(viewer.id);
    expect(JSON.stringify(progress)).not.toMatch(/bio|dietary_preferences|is_premium/);

    const anon = anonClient();
    const denied = await anon.rpc('get_city_progress', { p_city: city });
    expect(denied.error).toBeTruthy();
  });

  it('lets a moderator write editor picks and hides them after crowd scores unlock', async () => {
    const city = `Picks${Date.now().toString(36)}`;
    const diner = await createTestUser(city);
    const moderator = await createTestUser(city);
    users.push(diner, moderator);

    await useApiAs(diner);
    await expect(saveCityEditorPick(city, 'Local Table', 'Weekday lunch')).rejects.toThrow();

    const { error: roleError } = await service.from('user_roles').insert({
      user_id: moderator.id,
      role: 'moderator',
    });
    if (roleError) throw new Error(roleError.message);

    await useApiAs(moderator);
    const pickId = await saveCityEditorPick(city, 'Local Table', 'Weekday lunch');
    expect(pickId).toBeTruthy();
    const listed = await fetchCityEditorPicks(city);
    expect(listed.map((row) => row.restaurantName)).toContain('Local Table');

    const other = await createTestUser(city);
    users.push(other);
    const diners = [diner, other];
    for (let index = 0; index < 5; index += 1) {
      await saveScoredReceipt(diners[index % 2], 'Busy Kitchen', city, 1200 + index * 10, true);
    }

    await useApiAs(diner);
    const unlocked = await fetchCityProgress(city);
    expect(unlocked.goAvoidUnlocked).toBe(true);
    expect(unlocked.editorPicks).toEqual([]);
    const hiddenFromDiner = await fetchCityEditorPicks(city);
    expect(hiddenFromDiner).toEqual([]);

    const steal = await diner.client.from('city_editor_picks').insert({
      city_key: city.toLowerCase(),
      city,
      restaurant_key: 'stolen',
      restaurant_name: 'Stolen',
      note: 'nope',
    });
    expect(steal.error).toBeTruthy();
  });

  it('keeps scattered scans sparse and restricts editor pick data to RPCs', async () => {
    const city = 'Scattered' + Date.now().toString(36);
    const diner = await createTestUser(city);
    const peer = await createTestUser(city);
    const admin = await createTestUser(city);
    users.push(diner, peer, admin);

    const { error: roleError } = await service.from('user_roles').insert({
      user_id: admin.id,
      role: 'admin',
    });
    if (roleError) throw new Error(roleError.message);

    for (let index = 0; index < 6; index += 1) {
      await saveScoredReceipt(
        index % 2 === 0 ? diner : peer,
        'Separate ' + index,
        city,
        900,
        true,
      );
    }

    await useApiAs(admin);
    const pickId = await saveCityEditorPick(
      city,
      'Local Table',
      'Weekday lunch',
    );

    await useApiAs(diner);
    const progress = await fetchCityProgress(city);
    expect(progress.scanCount).toBe(6);
    expect(progress.sparse).toBe(true);
    expect(progress.goAvoidUnlocked).toBe(false);
    expect(progress.editorPicks.map((pick) => pick.id)).toEqual([pickId]);
    expect(
      progress.fallbackCities.some((row) => row.cityKey === city.toLowerCase()),
    ).toBe(false);

    const direct = await diner.client
      .from('city_editor_picks')
      .select('*')
      .eq('id', pickId);
    expect(direct.error).toBeTruthy();

    const update = await diner.client
      .from('city_editor_picks')
      .update({ note: 'Changed' })
      .eq('id', pickId);
    expect(update.error).toBeTruthy();
    const remove = await diner.client
      .from('city_editor_picks')
      .delete()
      .eq('id', pickId);
    expect(remove.error).toBeTruthy();

    const deniedDelete = await diner.client.rpc('delete_city_editor_pick', {
      p_id: pickId,
    });
    expect(deniedDelete.error).toBeTruthy();

    const anon = anonClient();
    expect(
      (await anon.from('city_editor_picks').select('*')).error,
    ).toBeTruthy();
    expect(
      (await anon.rpc('list_city_editor_picks', { p_city: city })).error,
    ).toBeTruthy();
    expect(
      (
        await anon.rpc('upsert_city_editor_pick', {
          p_city: city,
          p_restaurant: 'Anonymous',
          p_note: 'No',
        })
      ).error,
    ).toBeTruthy();
    expect(
      (await anon.rpc('delete_city_editor_pick', { p_id: pickId })).error,
    ).toBeTruthy();
    expect(
      (await diner.client.rpc('city_visible_receipts', { p_city_key: '' }))
        .error,
    ).toBeTruthy();

    const scores = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key')
      .eq('city_key', city.toLowerCase())
      .eq('restaurant_key', 'local table');
    expect(scores.error).toBeNull();
    expect(scores.data).toEqual([]);

    await useApiAs(admin);
    await deleteCityEditorPick(pickId);
    await expect(fetchCityEditorPicks(city)).resolves.toEqual([]);

    const remaining = await saveCityEditorPick(
      city,
      'Local Table',
      'Still an editorial note',
    );
    const { error: revokeError } = await service
      .from('user_roles')
      .delete()
      .eq('user_id', admin.id);
    expect(revokeError).toBeNull();
    await expect(
      saveCityEditorPick(city, 'Local Table', 'Revoked'),
    ).rejects.toThrow();
    await expect(deleteCityEditorPick(remaining)).rejects.toThrow();
  });

  it('returns same-country fallbacks and skips cities without backed scans', async () => {
    const suffix = Date.now().toString(36);
    const city = 'Current' + suffix;
    const same = 'Same' + suffix;
    const foreign = 'Foreign' + suffix;
    const unbacked = 'Unbacked' + suffix;
    const viewer = await createTestUser(city);
    const peer = await createTestUser(same);
    users.push(viewer, peer);

    expect(
      (
        await service
          .from('users')
          .update({ country: 'IS' })
          .eq('id', viewer.id)
      ).error,
    ).toBeNull();
    const setPeerCountry = async (country: string) => {
      const { error } = await service
        .from('users')
        .update({ country })
        .eq('id', peer.id);
      expect(error).toBeNull();
    };
    await saveScoredReceipt(viewer, 'Current Cafe', city, 900, true);
    await setPeerCountry('IS');
    await saveScoredReceipt(peer, 'Same Cafe', same, 900, true);
    await saveScoredReceipt(peer, 'Unbacked Cafe', unbacked, 900, false);
    await setPeerCountry('US');
    await saveScoredReceipt(peer, 'Foreign Cafe', foreign, 900, true);

    await useApiAs(viewer);
    const progress = await fetchCityProgress(city);
    expect(progress.fallbackCities.map((row) => row.city)).toEqual([same]);

    const { error } = await service
      .from('users')
      .update({ country: null })
      .eq('id', viewer.id);
    expect(error).toBeNull();
    const { data, error: rpcError } = await viewer.client.rpc(
      'get_city_progress',
      { p_city: '' },
    );
    expect(rpcError).toBeNull();
    expect(data.editor_picks).toEqual([]);
    expect(Array.isArray(data.fallback_cities)).toBe(true);
    expect(data.fallback_cities.length).toBeLessThanOrEqual(5);
  });

  it('keeps editor picks on the matching city and country', async () => {
    const suffix = Date.now().toString(36);
    const city = 'Twin' + suffix;
    const usMod = await createTestUser(city);
    const isMod = await createTestUser(city);
    users.push(usMod, isMod);

    expect(
      (await service.from('users').update({ country: 'US' }).eq('id', usMod.id)).error,
    ).toBeNull();
    expect(
      (await service.from('users').update({ country: 'IS' }).eq('id', isMod.id)).error,
    ).toBeNull();
    expect(
      (
        await service.from('user_roles').insert([
          { user_id: usMod.id, role: 'moderator' },
          { user_id: isMod.id, role: 'moderator' },
        ])
      ).error,
    ).toBeNull();

    await useApiAs(usMod);
    const usPick = await saveCityEditorPick(city, 'Harbor Table', 'US lunch');
    await useApiAs(isMod);
    const isPick = await saveCityEditorPick(city, 'Harbor Table', 'IS lunch');
    expect(usPick).not.toBe(isPick);

    await useApiAs(usMod);
    expect((await fetchCityEditorPicks(city)).map((row) => row.note)).toEqual(['US lunch']);
    await useApiAs(isMod);
    expect((await fetchCityEditorPicks(city)).map((row) => row.note)).toEqual(['IS lunch']);
  });
});
