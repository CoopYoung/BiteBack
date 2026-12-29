import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

async function scoredPost(user: TestUser, caption: string): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: 'Rate Grill',
    subtotal: 8,
    total: 10,
    totalCalories: 500,
    locationCity: user.username,
  });
  const { data, error } = await user.client
    .from('posts')
    .insert({ user_id: user.id, receipt_id: receiptId, caption })
    .select('id')
    .single();
  if (error || !data?.id) throw new Error(error?.message ?? 'post failed');
  return data.id as string;
}

describe('write rate limits', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects the eleventh post in an hour and still allows another diner', async () => {
    const diner = await createTestUser('Austin');
    const other = await createTestUser('Chicago');
    created.push(diner, other);

    for (let index = 0; index < 10; index += 1) {
      const { error } = await diner.client.from('posts').insert({
        user_id: diner.id,
        caption: `Post ${index}`,
      });
      expect(error).toBeNull();
    }

    const { data: first } = await diner.client
      .from('posts')
      .select('id')
      .eq('user_id', diner.id)
      .limit(1)
      .single();
    const { error: removed } = await diner.client.from('posts').delete().eq('id', first?.id as string);
    expect(removed).toBeNull();

    const { error: blocked } = await diner.client.from('posts').insert({
      user_id: diner.id,
      caption: 'One too many',
    });
    expect(blocked?.message).toMatch(/Too many writes/);

    const hidden = await diner.client.from('write_events').select('id');
    expect(hidden.error).not.toBeNull();

    const { count: recorded } = await service
      .from('write_events')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', diner.id)
      .eq('kind', 'post');
    expect(recorded).toBe(10);

    const { count } = await diner.client
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', diner.id);
    expect(count).toBe(9);

    const { error: otherPost } = await other.client.from('posts').insert({
      user_id: other.id,
      caption: 'Other diner',
    });
    expect(otherPost).toBeNull();
  });

  it('holds the post cap when one diner inserts concurrently', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const results = await Promise.all(
      Array.from({ length: 15 }, (_, index) =>
        diner.client.from('posts').insert({
          user_id: diner.id,
          caption: `Concurrent ${index}`,
        })
      )
    );
    const accepted = results.filter((result) => result.error == null).length;
    const rejected = results.filter((result) => result.error?.message.match(/Too many writes/)).length;
    expect(accepted).toBe(10);
    expect(rejected).toBe(5);

    const { count } = await diner.client
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', diner.id);
    expect(count).toBe(10);
  });

  it('caps comments, likes, and follows, and prunes rows older than the window', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Chicago');
    created.push(author, diner);

    const postId = await scoredPost(author, 'Rate target');

    for (let index = 0; index < 30; index += 1) {
      const { error } = await diner.client.from('post_comments').insert({
        post_id: postId,
        user_id: diner.id,
        body: `Comment ${index}`,
      });
      expect(error).toBeNull();
    }
    const { error: extraComment } = await diner.client.from('post_comments').insert({
      post_id: postId,
      user_id: diner.id,
      body: 'One too many',
    });
    expect(extraComment?.message).toMatch(/Too many writes/);

    const likeTargets: string[] = [];
    for (let index = 0; index < 61; index += 1) {
      const { data, error } = await service
        .from('posts')
        .insert({ user_id: author.id, caption: `Like target ${index}` })
        .select('id')
        .single();
      expect(error).toBeNull();
      likeTargets.push(data?.id as string);
    }
    for (let index = 0; index < 60; index += 1) {
      const { error } = await diner.client.from('post_likes').insert({
        post_id: likeTargets[index],
        user_id: diner.id,
      });
      expect(error).toBeNull();
    }
    const { error: extraLike } = await diner.client.from('post_likes').insert({
      post_id: likeTargets[60],
      user_id: diner.id,
    });
    expect(extraLike?.message).toMatch(/Too many writes/);

    const followTargets: string[] = [];
    for (let index = 0; index < 31; index += 1) {
      const id = crypto.randomUUID();
      const username = `f${Date.now().toString(36)}${index}`;
      const { error } = await service.from('users').insert({
        id,
        username,
        display_name: username,
        city: 'Denver',
      });
      expect(error).toBeNull();
      followTargets.push(id);
    }
    for (let index = 0; index < 30; index += 1) {
      const { error } = await diner.client.from('user_follows').insert({
        follower_id: diner.id,
        following_id: followTargets[index],
      });
      expect(error).toBeNull();
    }
    const { error: extraFollow } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: followTargets[30],
    });
    expect(extraFollow?.message).toMatch(/Too many writes/);
    await service.from('users').delete().in('id', followTargets);

    const stale = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { error: staleError } = await service.from('write_events').insert({
      user_id: diner.id,
      kind: 'post',
      created_at: stale,
    });
    expect(staleError).toBeNull();

    const { error: afterWindow } = await diner.client.from('posts').insert({
      user_id: diner.id,
      caption: 'After prune window',
    });
    expect(afterWindow).toBeNull();

    const { data: remaining } = await service
      .from('write_events')
      .select('created_at')
      .eq('user_id', diner.id)
      .eq('kind', 'post');
    expect((remaining ?? []).some((row) => row.created_at === stale)).toBe(false);
  });
});
