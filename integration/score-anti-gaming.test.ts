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
  extras: { receiptDate?: string; image?: boolean } = {},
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
    await saveScoredReceipt(established, 'Weight House', 'Dallas', { receiptDate: '2026-12-01' });
    const backed = await saveScoredReceipt(established, 'Weight House', 'Austin', {
      receiptDate: '2026-12-02',
    });
    const unbacked = await saveScoredReceipt(newbie, 'Weight House', 'Austin', { image: false });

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
});
