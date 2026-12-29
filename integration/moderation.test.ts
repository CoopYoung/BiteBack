import {
  dismissContentReports,
  fetchOpenReportQueue,
  fetchRecentPosts,
  fetchRestaurantReviews,
  unhideContentTarget,
} from '@/lib/api';
import { createClient } from '@supabase/supabase-js';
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

async function makeModerator(user: TestUser): Promise<void> {
  const { error } = await service.from('user_roles').insert({ user_id: user.id, role: 'moderator' });
  if (error) throw new Error(error.message);
}

describe('content moderation', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects a self-report, a duplicate open report, and hides at three reporters', async () => {
    const author = await createTestUser('Austin');
    const a = await createTestUser('Austin');
    const b = await createTestUser('Dallas');
    const c = await createTestUser('Chicago');
    created.push(author, a, b, c);

    const { data: post, error: postError } = await author.client
      .from('posts')
      .insert({ user_id: author.id, caption: 'Reported score' })
      .select('id')
      .single();
    expect(postError).toBeNull();
    const postId = post?.id as string;

    const own = await author.client.from('content_reports').insert({
      reporter_id: author.id,
      target_type: 'post',
      target_id: postId,
      reason: 'spam',
    });
    expect(own.error?.message).toMatch(/own content/);

    const first = await a.client.from('content_reports').insert({
      reporter_id: a.id,
      target_type: 'post',
      target_id: postId,
      reason: 'spam',
    });
    expect(first.error).toBeNull();

    const duplicate = await a.client.from('content_reports').insert({
      reporter_id: a.id,
      target_type: 'post',
      target_id: postId,
      reason: 'harassment',
    });
    expect(duplicate.error).not.toBeNull();

    expect(
      (
        await b.client.from('content_reports').insert({
          reporter_id: b.id,
          target_type: 'post',
          target_id: postId,
          reason: 'inappropriate',
        })
      ).error,
    ).toBeNull();

    const stillVisible = await b.client.from('posts').select('id, hidden_at').eq('id', postId);
    expect(stillVisible.data).toHaveLength(1);
    expect(stillVisible.data?.[0]?.hidden_at).toBeNull();

    expect(
      (
        await c.client.from('content_reports').insert({
          reporter_id: c.id,
          target_type: 'post',
          target_id: postId,
          reason: 'other',
        })
      ).error,
    ).toBeNull();

    const hiddenFromOther = await b.client.from('posts').select('id').eq('id', postId);
    expect(hiddenFromOther.data ?? []).toHaveLength(0);

    const authorSees = await author.client.from('posts').select('id, hidden_at').eq('id', postId);
    expect(authorSees.data).toHaveLength(1);
    expect(authorSees.data?.[0]?.hidden_at).toBeTruthy();

    await useApiAs(b);
    const feed = await fetchRecentPosts(50);
    expect(feed.some((row) => row.id === postId)).toBe(false);

    await useApiAs(author);
    const ownFeed = await fetchRecentPosts(50);
    expect(ownFeed.some((row) => row.id === postId)).toBe(true);
  });

  it('excludes a hidden review from the public list and the summary', async () => {
    const author = await createTestUser('Austin');
    const reporters = await Promise.all([
      createTestUser('Austin'),
      createTestUser('Dallas'),
      createTestUser('Chicago'),
    ]);
    created.push(author, ...reporters);

    const { data: review, error } = await author.client
      .from('restaurant_reviews')
      .insert({
        user_id: author.id,
        restaurant_name: 'Hide Cafe',
        restaurant_key: 'hide cafe',
        rating: 5,
        body: 'Hidden later',
      })
      .select('id')
      .single();
    expect(error).toBeNull();

    for (const reporter of reporters) {
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'review',
        target_id: review?.id,
        reason: 'spam',
      });
      expect(inserted.error).toBeNull();
    }

    const other = reporters[0];
    const listed = await other.client
      .from('restaurant_reviews')
      .select('id')
      .eq('restaurant_key', 'hide cafe');
    expect(listed.data ?? []).toHaveLength(0);

    const authorListed = await author.client
      .from('restaurant_reviews')
      .select('id, hidden_at')
      .eq('id', review?.id as string);
    expect(authorListed.data?.[0]?.hidden_at).toBeTruthy();

    const summary = await other.client.rpc('get_restaurant_review_summary', {
      p_restaurant: 'Hide Cafe',
      p_city: '',
    });
    expect(summary.error).toBeNull();
    const row = Array.isArray(summary.data) ? summary.data[0] : summary.data;
    expect(row?.review_count).toBe(0);

    await useApiAs(other);
    const bundle = await fetchRestaurantReviews('Hide Cafe', other.id);
    expect(bundle.summary.count).toBe(0);
    expect(bundle.reviews).toHaveLength(0);
  });

  it('denies moderator RPCs to a regular diner and lets a moderator unhide and dismiss', async () => {
    const author = await createTestUser('Austin');
    const reporter = await createTestUser('Dallas');
    const moderator = await createTestUser('Chicago');
    created.push(author, reporter, moderator);
    await makeModerator(moderator);

    const { data: post } = await author.client
      .from('posts')
      .insert({ user_id: author.id, caption: 'Queue score' })
      .select('id')
      .single();
    const postId = post?.id as string;

    expect(
      (
        await reporter.client.from('content_reports').insert({
          reporter_id: reporter.id,
          target_type: 'post',
          target_id: postId,
          reason: 'spam',
        })
      ).error,
    ).toBeNull();

    const denied = await reporter.client.rpc('list_open_content_reports', {
      p_limit: 20,
      p_offset: 0,
    });
    expect(denied.error?.message).toMatch(/permission denied/i);

    const selfGrant = await reporter.client.from('user_roles').insert({
      user_id: reporter.id,
      role: 'moderator',
    });
    expect(selfGrant.error).not.toBeNull();

    await useApiAs(reporter);
    await expect(fetchOpenReportQueue()).rejects.toThrow(/permission denied|Failed to load reports/);

    const hidden = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'post',
      p_target_id: postId,
    });
    expect(hidden.error).toBeNull();

    const gone = await reporter.client.from('posts').select('id').eq('id', postId);
    expect(gone.data ?? []).toHaveLength(0);

    await useApiAs(moderator);
    const queue = await fetchOpenReportQueue();
    expect(queue.some((row) => row.target_id === postId)).toBe(true);

    await unhideContentTarget('post', postId);
    const visible = await reporter.client.from('posts').select('id, hidden_at').eq('id', postId);
    expect(visible.data?.[0]?.hidden_at).toBeNull();

    await dismissContentReports('post', postId);
    const after = await fetchOpenReportQueue();
    expect(after.some((row) => row.target_id === postId)).toBe(false);

    const reports = await reporter.client
      .from('content_reports')
      .select('status')
      .eq('target_id', postId);
    expect(reports.data?.[0]?.status).toBe('dismissed');
  });

  it('rate-limits the twenty-first report in an hour', async () => {
    const reporter = await createTestUser('Austin');
    created.push(reporter);
    const authors: TestUser[] = [];
    for (let index = 0; index < 21; index += 1) {
      const author = await createTestUser('Austin');
      authors.push(author);
      created.push(author);
      const { data: post } = await author.client
        .from('posts')
        .insert({ user_id: author.id, caption: `Cap ${index}` })
        .select('id')
        .single();
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'post',
        target_id: post?.id,
        reason: 'spam',
      });
      if (index < 20) {
        expect(inserted.error).toBeNull();
      } else {
        expect(inserted.error?.message).toMatch(/Too many writes/);
      }
    }
  });

  it('hides a blocked diner\'s posts from the blocker', async () => {
    const author = await createTestUser('Austin');
    const blocker = await createTestUser('Dallas');
    created.push(author, blocker);

    const { data: post } = await author.client
      .from('posts')
      .insert({ user_id: author.id, caption: 'Blocked score' })
      .select('id')
      .single();

    const blocked = await blocker.client.from('user_blocks').insert({
      blocker_id: blocker.id,
      blocked_id: author.id,
    });
    expect(blocked.error).toBeNull();

    const seen = await blocker.client.from('posts').select('id').eq('id', post?.id as string);
    expect(seen.data ?? []).toHaveLength(0);

    const own = await author.client.from('posts').select('id').eq('id', post?.id as string);
    expect(own.data).toHaveLength(1);
  });

  it('hides a reported user\'s posts, comments, and reviews until a moderator unhides them', async () => {
    const author = await createTestUser('Austin');
    const other = await createTestUser('Dallas');
    const moderator = await createTestUser('Chicago');
    const reporters = await Promise.all([
      createTestUser('Austin'),
      createTestUser('Dallas'),
      createTestUser('Chicago'),
    ]);
    created.push(author, other, moderator, ...reporters);
    await makeModerator(moderator);
    const anon = anonClient();

    const { data: post, error: postError } = await author.client
      .from('posts')
      .insert({ user_id: author.id, caption: 'Hidden author score' })
      .select('id')
      .single();
    expect(postError).toBeNull();

    const { data: comment, error: commentError } = await author.client
      .from('post_comments')
      .insert({ user_id: author.id, post_id: post?.id, body: 'Hidden author comment' })
      .select('id')
      .single();
    expect(commentError).toBeNull();

    const { data: review, error: reviewError } = await author.client
      .from('restaurant_reviews')
      .insert({
        user_id: author.id,
        restaurant_name: 'Hidden Author Cafe',
        restaurant_key: 'hidden author cafe',
        rating: 4,
        body: 'Still mine',
      })
      .select('id')
      .single();
    expect(reviewError).toBeNull();

    for (const reporter of reporters) {
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'user',
        target_id: author.id,
        reason: 'spam',
      });
      expect(inserted.error).toBeNull();
    }

    const hiddenProfile = await service.from('users').select('hidden_at').eq('id', author.id).single();
    expect(hiddenProfile.data?.hidden_at).toBeTruthy();

    expect((await other.client.from('posts').select('id').eq('id', post?.id as string)).data ?? []).toHaveLength(0);
    expect((await anon.from('posts').select('id').eq('id', post?.id as string)).data ?? []).toHaveLength(0);
    expect(
      (await other.client.from('post_comments').select('id').eq('id', comment?.id as string)).data ?? [],
    ).toHaveLength(0);
    expect(
      (await other.client.from('restaurant_reviews').select('id').eq('id', review?.id as string)).data ?? [],
    ).toHaveLength(0);
    expect(
      (await anon.from('restaurant_reviews').select('id').eq('id', review?.id as string)).data ?? [],
    ).toHaveLength(0);

    const hiddenSummary = await other.client.rpc('get_restaurant_review_summary', {
      p_restaurant: 'Hidden Author Cafe',
      p_city: '',
    });
    const hiddenRow = Array.isArray(hiddenSummary.data) ? hiddenSummary.data[0] : hiddenSummary.data;
    expect(hiddenRow?.review_count).toBe(0);

    const authorPost = await author.client.from('posts').select('id, hidden_at').eq('id', post?.id as string);
    expect(authorPost.data).toHaveLength(1);
    const authorComment = await author.client
      .from('post_comments')
      .select('id, hidden_at')
      .eq('id', comment?.id as string);
    expect(authorComment.data).toHaveLength(1);
    const authorReview = await author.client
      .from('restaurant_reviews')
      .select('id, hidden_at')
      .eq('id', review?.id as string);
    expect(authorReview.data).toHaveLength(1);
    const authorProfile = await author.client.rpc('get_own_profile');
    expect((authorProfile.data as { hidden_at?: string | null } | null)?.hidden_at).toBeTruthy();

    const unhidden = await moderator.client.rpc('unhide_content_target', {
      p_target_type: 'user',
      p_target_id: author.id,
    });
    expect(unhidden.error).toBeNull();

    expect((await other.client.from('posts').select('id').eq('id', post?.id as string)).data).toHaveLength(1);
    expect((await anon.from('posts').select('id').eq('id', post?.id as string)).data).toHaveLength(1);
    expect(
      (await other.client.from('post_comments').select('id').eq('id', comment?.id as string)).data,
    ).toHaveLength(1);
    expect(
      (await other.client.from('restaurant_reviews').select('id').eq('id', review?.id as string)).data,
    ).toHaveLength(1);
    expect(
      (await anon.from('restaurant_reviews').select('id').eq('id', review?.id as string)).data,
    ).toHaveLength(1);

    const visibleSummary = await other.client.rpc('get_restaurant_review_summary', {
      p_restaurant: 'Hidden Author Cafe',
      p_city: '',
    });
    const visibleRow = Array.isArray(visibleSummary.data) ? visibleSummary.data[0] : visibleSummary.data;
    expect(visibleRow?.review_count).toBe(1);
  });

  it('does not let an author clear hidden_at on their own hidden post', async () => {
    const author = await createTestUser('Austin');
    const moderator = await createTestUser('Chicago');
    created.push(author, moderator);
    await makeModerator(moderator);

    const { data: post } = await author.client
      .from('posts')
      .insert({ user_id: author.id, caption: 'Locked hide' })
      .select('id')
      .single();
    const postId = post?.id as string;

    const hidden = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'post',
      p_target_id: postId,
    });
    expect(hidden.error).toBeNull();

    await author.client.from('posts').update({ hidden_at: null }).eq('id', postId);

    const stillHidden = await author.client.from('posts').select('id, hidden_at').eq('id', postId).single();
    expect(stillHidden.data?.hidden_at).toBeTruthy();

    const other = await createTestUser('Dallas');
    created.push(other);
    expect((await other.client.from('posts').select('id').eq('id', postId)).data ?? []).toHaveLength(0);
  });
});
