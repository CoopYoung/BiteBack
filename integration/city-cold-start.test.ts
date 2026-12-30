import { createClient } from '@supabase/supabase-js';
import {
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
});
