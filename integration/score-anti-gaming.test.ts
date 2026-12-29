import { createClient } from '@supabase/supabase-js';
import {
  fetchOpenScoreFlags,
  fetchRestaurantBitterScore,
  reviewScoreFlag,
  saveMealRating,
  saveReceipt,
  saveRestaurantReview,
  saveRestaurantVerdict,
} from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import { WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE } from '@/lib/scoreLimits';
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
  extras: { receiptDate?: string; image?: boolean; imageHash?: string } = {},
): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(
    user.id,
    extras.image === false ? undefined : 'file:///private.jpg',
  );
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: 800,
    locationCity: city,
    receiptDate: extras.receiptDate,
    imageHash: extras.imageHash,
  });
  return receiptId;
}

describe('score anti-gaming', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects the ninth rating for one restaurant in a week and keeps other restaurants open', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    const meals: string[] = [];
    for (let index = 0; index < 9; index += 1) {
      meals.push(await saveScoredReceipt(ada, 'Weekly Cap Grill', 'Austin'));
    }
    await useApiAs(ada);
    for (let index = 0; index < 8; index += 1) {
      await saveMealRating({
        userId: ada.id,
        receiptId: meals[index],
        taste: 4,
      });
    }
    await expect(
      saveMealRating({
        userId: ada.id,
        receiptId: meals[8],
        taste: 5,
      }),
    ).rejects.toThrow(WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE);

    const other = await saveScoredReceipt(ada, 'Other Cap Grill', 'Austin');
    await useApiAs(ada);
    await expect(
      saveMealRating({
        userId: ada.id,
        receiptId: other,
        taste: 3,
      }),
    ).resolves.toMatchObject({ taste: 3 });
  });

  it('rate-limits reviews and verdicts per restaurant per week', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    await useApiAs(ada);
    await saveRestaurantReview({
      userId: ada.id,
      restaurantName: 'Review Cap',
      city: 'Austin',
      rating: 4,
      body: 'First',
      displayName: ada.username,
    });
    await ada.client.from('restaurant_reviews').delete().eq('user_id', ada.id);
    await saveRestaurantReview({
      userId: ada.id,
      restaurantName: 'Review Cap',
      city: 'Austin',
      rating: 5,
      body: 'Second',
      displayName: ada.username,
    });
    await ada.client.from('restaurant_reviews').delete().eq('user_id', ada.id);
    await expect(
      saveRestaurantReview({
        userId: ada.id,
        restaurantName: 'Review Cap',
        city: 'Austin',
        rating: 3,
        body: 'Third',
        displayName: ada.username,
      }),
    ).rejects.toThrow(/reviewed this restaurant enough this week/);

    for (let index = 0; index < 3; index += 1) {
      await saveRestaurantVerdict({
        userId: ada.id,
        verdict: 'go',
        restaurantName: 'Verdict Cap',
        city: 'Austin',
      });
      const mine = await ada.client
        .from('posts')
        .select('id')
        .eq('user_id', ada.id)
        .eq('restaurant_key', 'verdict cap');
      const id = mine.data?.[0]?.id as string | undefined;
      if (id) await ada.client.from('posts').delete().eq('id', id);
    }
    await expect(
      saveRestaurantVerdict({
        userId: ada.id,
        verdict: 'avoid',
        restaurantName: 'Verdict Cap',
        city: 'Austin',
      }),
    ).rejects.toThrow(/Go\/Avoid verdicts for this restaurant this week/);
  });

  it('weights a backed established rating above an unbacked new account', async () => {
    const established = await createTestUser('Austin');
    const newbie = await createTestUser('Austin');
    created.push(established, newbie);

    await service
      .from('users')
      .update({ created_at: '2026-11-01T00:00:00.000Z' })
      .eq('id', established.id);
    await saveScoredReceipt(established, 'Weight House', 'Dallas');
    const backed = await saveScoredReceipt(established, 'Weight House', 'Austin');
    const unbacked = await saveScoredReceipt(newbie, 'Weight House', 'Austin', { image: false });
    const marked = await service.rpc('mark_receipt_score_backed', {
      p_receipt_id: backed,
      p_user_id: established.id,
    });
    expect(marked.error).toBeNull();
    await service.rpc('refresh_bitter_scores');

    await useApiAs(established);
    await saveMealRating({ userId: established.id, receiptId: backed, taste: 5, quality: 5, portion: 5 });
    await useApiAs(newbie);
    await saveMealRating({ userId: newbie.id, receiptId: unbacked, taste: 1, quality: 1, portion: 1 });

    await useApiAs(established);
    const score = await fetchRestaurantBitterScore('Weight House', 'Austin');
    expect(score?.components.taste ?? 0).toBeGreaterThan(70);
  });

  it('caps one diner at four receipts toward a restaurant score', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    created.push(ada, nia);
    await service.from('users').update({ created_at: '2026-11-01T00:00:00.000Z' }).eq('id', ada.id);
    await service.from('users').update({ created_at: '2026-11-01T00:00:00.000Z' }).eq('id', nia.id);
    await saveScoredReceipt(ada, 'Cap House', 'Austin');
    await saveScoredReceipt(ada, 'Other City Cap', 'Dallas');
    for (let index = 0; index < 6; index += 1) {
      await saveScoredReceipt(ada, 'Cap House', 'Austin');
    }
    await saveScoredReceipt(nia, 'Cap House', 'Austin');
    await saveScoredReceipt(nia, 'Peer Cap', 'Austin');

    await useApiAs(ada);
    const score = await fetchRestaurantBitterScore('Cap House', 'Austin');
    expect(score?.sampleCount).toBe(5);
  });

  it('flags a new-account rating burst, drops it from the score, and lets a moderator clear it', async () => {
    const diners: TestUser[] = [];
    for (let index = 0; index < 6; index += 1) {
      const diner = await createTestUser('Austin');
      created.push(diner);
      diners.push(diner);
    }
    const meals: string[] = [];
    for (const diner of diners) {
      meals.push(await saveScoredReceipt(diner, 'Burst House', 'Austin'));
    }
    for (let index = 0; index < diners.length; index += 1) {
      await useApiAs(diners[index]);
      await saveMealRating({
        userId: diners[index].id,
        receiptId: meals[index],
        taste: 1,
        quality: 1,
        portion: 1,
      });
    }

    const { data: flags } = await service
      .from('score_abuse_flags')
      .select('id, status, restaurant_key')
      .eq('restaurant_key', 'burst house');
    expect((flags ?? []).some((row) => row.status === 'pending')).toBe(true);

    const { data: excluded } = await service
      .from('meal_ratings')
      .select('id')
      .eq('restaurant_key', 'burst house')
      .eq('score_excluded', true);
    expect((excluded ?? []).length).toBeGreaterThanOrEqual(6);

    const anon = anonClient();
    const anonList = await anon.rpc('list_open_score_flags');
    expect(anonList.error).not.toBeNull();

    const moderator = await createTestUser('Austin');
    created.push(moderator);
    const { error: roleError } = await service
      .from('user_roles')
      .insert({ user_id: moderator.id, role: 'moderator' });
    expect(roleError).toBeNull();
    await useApiAs(moderator);
    const open = await fetchOpenScoreFlags();
    const flag = open.find((row) => row.restaurant_key === 'burst house');
    expect(flag).toBeTruthy();
    await reviewScoreFlag(flag!.id, 'cleared');

    const { data: restored } = await service
      .from('meal_ratings')
      .select('id')
      .eq('restaurant_key', 'burst house')
      .eq('score_excluded', true);
    expect(restored ?? []).toHaveLength(0);
  });

  it('rejects a client write of score_backed and ignores a fake image URL', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    const receiptId = await saveScoredReceipt(ada, 'Fake Scan Grill', 'Austin', { image: false });

    const forged = await ada.client
      .from('receipts')
      .update({ score_backed: true, image_url: 'forged/path/original.jpg', receipt_date: '2026-12-01' })
      .eq('id', receiptId);
    expect(forged.error).toBeNull();

    const urlOnly = await ada.client
      .from('receipts')
      .update({ image_url: 'forged/path/original.jpg', image_hash: 'abcdef12', receipt_date: '2026-12-01' })
      .eq('id', receiptId);
    expect(urlOnly.error).toBeNull();

    const { data } = await service
      .from('receipts')
      .select('score_backed')
      .eq('id', receiptId)
      .single();
    expect(data?.score_backed).toBe(false);

    const clientRpc = await ada.client.rpc('mark_receipt_score_backed', {
      p_receipt_id: receiptId,
      p_user_id: ada.id,
    });
    expect(clientRpc.error).not.toBeNull();
  });

  it('marks a receipt backed after this user scanned that hash, and ignores unscanned or borrowed hashes', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    created.push(ada, nia);
    const scannedHash = `ada${Date.now().toString(16)}hash`;
    const borrowedHash = `nia${Date.now().toString(16)}hash`;

    const recorded = await service.rpc('record_receipt_scan_success', {
      p_user_id: ada.id,
      p_image_hash: scannedHash,
    });
    expect(recorded.error).toBeNull();
    const otherScan = await service.rpc('record_receipt_scan_success', {
      p_user_id: nia.id,
      p_image_hash: borrowedHash,
    });
    expect(otherScan.error).toBeNull();

    const backedId = await saveScoredReceipt(ada, 'Scan Then Save', 'Austin', {
      imageHash: scannedHash,
    });
    const unscannedId = await saveScoredReceipt(ada, 'Hash Only Grill', 'Austin', {
      imageHash: `none${Date.now().toString(16)}hash`,
    });
    const borrowedId = await saveScoredReceipt(ada, 'Borrowed Hash Grill', 'Austin', {
      imageHash: borrowedHash,
    });

    const { data: rows } = await service
      .from('receipts')
      .select('id, score_backed')
      .in('id', [backedId, unscannedId, borrowedId]);
    const byId = new Map((rows ?? []).map((row) => [row.id as string, row.score_backed === true]));
    expect(byId.get(backedId)).toBe(true);
    expect(byId.get(unscannedId)).toBe(false);
    expect(byId.get(borrowedId)).toBe(false);

    const clientRecord = await ada.client.rpc('record_receipt_scan_success', {
      p_user_id: ada.id,
      p_image_hash: scannedHash,
    });
    expect(clientRecord.error).not.toBeNull();
  });

  it('keeps seed restaurant scores readable after the weighted refresh', async () => {
    const anon = anonClient();
    const { data, error } = await anon
      .from('restaurant_bitter_scores')
      .select('restaurant_key, score, sample_count')
      .eq('restaurant_key', 'taco stand');
    expect(error).toBeNull();
    expect((data ?? []).length).toBeGreaterThan(0);
    expect(Number(data?.[0]?.score)).toBeGreaterThan(0);
  });

  it('keeps the weekly rating cap when receipts are renamed to another restaurant', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    const meals: string[] = [];
    for (let index = 0; index < 8; index += 1) {
      meals.push(await saveScoredReceipt(ada, 'Rename Cap Grill', 'Austin'));
    }
    const extra = await saveScoredReceipt(ada, 'Rename Side Grill', 'Austin');
    await useApiAs(ada);
    for (const receiptId of meals) {
      await saveMealRating({ userId: ada.id, receiptId, taste: 4 });
    }
    await saveMealRating({ userId: ada.id, receiptId: extra, taste: 2 });

    // Moving a rated receipt into a restaurant that is already at the cap is rejected.
    const intoFull = await ada.client
      .from('receipts')
      .update({ restaurant_name: 'Rename Cap Grill' })
      .eq('id', extra);
    expect(intoFull.error?.message ?? '').toMatch(/rated this restaurant enough this week/);

    // Renaming the capped receipts away and back cannot free a ninth rating there.
    const away = await ada.client
      .from('receipts')
      .update({ restaurant_name: 'Rename Temp Grill' })
      .eq('user_id', ada.id)
      .eq('restaurant_name', 'Rename Cap Grill');
    expect(away.error).toBeNull();
    const ninth = await saveScoredReceipt(ada, 'Rename Temp Grill', 'Austin');
    await useApiAs(ada);
    await expect(
      saveMealRating({ userId: ada.id, receiptId: ninth, taste: 1 }),
    ).rejects.toThrow(WEEKLY_RESTAURANT_RATING_LIMIT_MESSAGE);
  });

  it('does not flag one new diner who rates several meals and items, and keeps a cleared burst cleared', async () => {
    const solo = await createTestUser('Austin');
    created.push(solo);
    const soloMeals: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      soloMeals.push(await saveScoredReceipt(solo, 'Solo Ratings Grill', 'Austin'));
    }
    await useApiAs(solo);
    for (const receiptId of soloMeals) {
      await saveMealRating({ userId: solo.id, receiptId, taste: 5 });
    }
    const { data: soloFlags } = await service
      .from('score_abuse_flags')
      .select('id')
      .eq('restaurant_key', 'solo ratings grill');
    expect(soloFlags ?? []).toHaveLength(0);

    const diners: TestUser[] = [];
    for (let index = 0; index < 7; index += 1) {
      const diner = await createTestUser('Austin');
      created.push(diner);
      diners.push(diner);
    }
    const meals: string[] = [];
    for (const diner of diners) {
      meals.push(await saveScoredReceipt(diner, 'Cleared Burst Grill', 'Austin'));
    }
    for (let index = 0; index < 6; index += 1) {
      await useApiAs(diners[index]);
      await saveMealRating({ userId: diners[index].id, receiptId: meals[index], taste: 5 });
    }
    const moderator = await createTestUser('Austin');
    created.push(moderator);
    const { error: roleError } = await service
      .from('user_roles')
      .insert({ user_id: moderator.id, role: 'moderator' });
    expect(roleError).toBeNull();
    await useApiAs(moderator);
    const flag = (await fetchOpenScoreFlags()).find(
      (row) => row.restaurant_key === 'cleared burst grill',
    );
    expect(flag).toBeTruthy();
    await reviewScoreFlag(flag!.id, 'cleared');

    await useApiAs(diners[6]);
    await saveMealRating({ userId: diners[6].id, receiptId: meals[6], taste: 5 });
    const { data: after } = await service
      .from('meal_ratings')
      .select('id')
      .eq('restaurant_key', 'cleared burst grill')
      .eq('score_excluded', true);
    expect(after ?? []).toHaveLength(0);
    const { data: pending } = await service
      .from('score_abuse_flags')
      .select('id')
      .eq('restaurant_key', 'cleared burst grill')
      .eq('status', 'pending');
    expect(pending ?? []).toHaveLength(0);
  });
});
