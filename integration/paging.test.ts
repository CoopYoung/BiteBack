import {
  fetchNotifications,
  fetchReceiptHistory,
  fetchRecentPosts,
  fetchRestaurantReviews,
  historyCursorFrom,
  saveReceipt,
  timeIdCursorFrom,
} from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('keyset paging and review summaries', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('pages receipt history with a stable newest order and keeps score sort', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const receiptId = await createDraftReceipt(diner.id);
      await saveReceipt(receiptId, diner.id, {
        restaurantName: `Paging Grill ${index}`,
        subtotal: 8 + index,
        total: 8 + index,
        totalCalories: 800 + index * 200,
      });
      ids.push(receiptId);
    }

    const first = await fetchReceiptHistory(diner.id, { limit: 2, sort: 'newest' });
    expect(first).toHaveLength(2);
    expect(first[0]?.created_at >= first[1]?.created_at).toBe(true);

    const second = await fetchReceiptHistory(diner.id, {
      limit: 2,
      sort: 'newest',
      cursor: historyCursorFrom(first[1]!, 'newest'),
    });
    expect(second).toHaveLength(1);
    expect(new Set([...first, ...second].map((row) => row.id)).size).toBe(3);
    expect(second[0]?.id).toBe(ids[0]);

    const byScore = await fetchReceiptHistory(diner.id, { limit: 2, sort: 'score' });
    expect(byScore[0]?.calories_per_dollar).toBeGreaterThanOrEqual(byScore[1]?.calories_per_dollar ?? 0);
    const scoreNext = await fetchReceiptHistory(diner.id, {
      limit: 2,
      sort: 'score',
      cursor: historyCursorFrom(byScore[1]!, 'score'),
    });
    expect(scoreNext).toHaveLength(1);
    expect(scoreNext[0]?.id).not.toBe(byScore[0]?.id);
    expect(scoreNext[0]?.id).not.toBe(byScore[1]?.id);
  });

  it('pages score sort across null and non-null calories_per_dollar', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const scores: Array<number | null> = [180, 120, 90, 40, 10, null, null];
    const inserted: Array<{ id: string; calories_per_dollar: number | null; created_at: string }> = [];
    for (let index = 0; index < scores.length; index += 1) {
      const score = scores[index];
      const { data, error } = await diner.client
        .from('receipts')
        .insert({
          user_id: diner.id,
          restaurant_name: `Null Score ${index}`,
          subtotal: 8,
          total: 8,
          total_calories: score == null ? 0 : score * 8,
          calories_per_dollar: score,
        })
        .select('id, calories_per_dollar, created_at')
        .single();
      expect(error).toBeNull();
      inserted.push({
        id: data!.id,
        calories_per_dollar: data!.calories_per_dollar == null ? null : Number(data!.calories_per_dollar),
        created_at: data!.created_at,
      });
    }

    await useApiAs(diner);
    const seen: string[] = [];
    let cursor = null as ReturnType<typeof historyCursorFrom> | null;
    for (let page = 0; page < 4; page += 1) {
      const rows = await fetchReceiptHistory(diner.id, { limit: 2, sort: 'score', cursor });
      if (rows.length === 0) break;
      seen.push(...rows.map((row) => row.id));
      cursor = historyCursorFrom(rows[rows.length - 1]!, 'score');
      if (rows.length < 2) break;
    }

    expect(seen).toHaveLength(inserted.length);
    expect(new Set(seen).size).toBe(inserted.length);

    const expected = [...inserted].sort((left, right) => {
      if (left.calories_per_dollar == null && right.calories_per_dollar == null) {
        if (left.created_at !== right.created_at) return left.created_at < right.created_at ? 1 : -1;
        return left.id < right.id ? 1 : -1;
      }
      if (left.calories_per_dollar == null) return 1;
      if (right.calories_per_dollar == null) return -1;
      if (left.calories_per_dollar !== right.calories_per_dollar) {
        return right.calories_per_dollar - left.calories_per_dollar;
      }
      if (left.created_at !== right.created_at) return left.created_at < right.created_at ? 1 : -1;
      return left.id < right.id ? 1 : -1;
    });
    expect(seen).toEqual(expected.map((row) => row.id));
    expect(expected.slice(-2).every((row) => row.calories_per_dollar == null)).toBe(true);
  });

  it('pages the community feed without repeating a boundary row', async () => {
    const author = await createTestUser('Austin');
    created.push(author);
    await useApiAs(author);
    const receiptId = await createDraftReceipt(author.id);
    await author.client
      .from('receipts')
      .update({
        restaurant_name: 'Feed Grill',
        subtotal: 8,
        total: 8,
        total_calories: 800,
        calories_per_dollar: 100,
      })
      .eq('id', receiptId);

    for (const caption of ['one', 'two', 'three']) {
      const { error } = await author.client.from('posts').insert({
        user_id: author.id,
        receipt_id: receiptId,
        caption,
      });
      expect(error).toBeNull();
    }

    await useApiAs(author);
    const first = await fetchRecentPosts(2);
    expect(first.length).toBeGreaterThanOrEqual(2);
    const next = await fetchRecentPosts(2, { cursor: timeIdCursorFrom(first[1]!) });
    const ids = [...first.slice(0, 2), ...next].map((post) => post.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('returns a server review summary and pages the review list', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    created.push(ada, nia);

    const { error: adaReview } = await ada.client.from('restaurant_reviews').insert({
      user_id: ada.id,
      restaurant_name: 'Summary Grill',
      restaurant_key: 'summary grill',
      city: 'Austin',
      rating: 5,
      body: 'Great',
    });
    expect(adaReview).toBeNull();
    const { error: niaReview } = await nia.client.from('restaurant_reviews').insert({
      user_id: nia.id,
      restaurant_name: 'Summary Grill',
      restaurant_key: 'summary grill',
      city: 'Dallas',
      rating: 3,
      body: 'Fine',
    });
    expect(niaReview).toBeNull();

    await useApiAs(ada);
    const bundle = await fetchRestaurantReviews('Summary Grill', ada.id, { limit: 1 });
    expect(bundle.summary.count).toBe(2);
    expect(bundle.summary.averageRating).toBe(4);
    expect(bundle.summary.distribution?.[5]).toBe(1);
    expect(bundle.summary.distribution?.[3]).toBe(1);
    expect(bundle.reviews).toHaveLength(1);

    const next = await fetchRestaurantReviews('Summary Grill', ada.id, {
      limit: 1,
      cursor: timeIdCursorFrom(bundle.reviews[0]!),
    });
    expect(next.reviews).toHaveLength(1);
    expect(next.reviews[0]?.id).not.toBe(bundle.reviews[0]?.id);
    expect(next.summary.count).toBe(2);

    const cityBundle = await fetchRestaurantReviews('Summary Grill', ada.id, { city: 'Austin' });
    expect(cityBundle.summary.count).toBe(1);
    expect(cityBundle.summary.averageRating).toBe(5);
  });

  it('pages notifications newest first', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Austin');
    created.push(author, diner);
    await useApiAs(author);

    const receiptId = await createDraftReceipt(author.id);
    await author.client
      .from('receipts')
      .update({
        restaurant_name: 'Note Grill',
        subtotal: 8,
        total: 8,
        total_calories: 800,
        calories_per_dollar: 100,
      })
      .eq('id', receiptId);
    const { data: post, error: postError } = await author.client
      .from('posts')
      .insert({ user_id: author.id, receipt_id: receiptId, caption: 'note meal' })
      .select('id')
      .single();
    expect(postError).toBeNull();

    const { error: likeError } = await diner.client.from('post_likes').insert({
      user_id: diner.id,
      post_id: post?.id,
    });
    expect(likeError).toBeNull();
    const { error: followError } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(followError).toBeNull();

    await useApiAs(author);
    const first = await fetchNotifications(author.id, 1);
    expect(first).toHaveLength(1);
    const second = await fetchNotifications(author.id, 1, timeIdCursorFrom(first[0]!));
    expect(second).toHaveLength(1);
    expect(second[0]?.id).not.toBe(first[0]?.id);
    expect(first[0]!.created_at >= second[0]!.created_at).toBe(true);
  });
});
