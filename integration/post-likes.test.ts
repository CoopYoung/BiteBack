import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('community post likes', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('counts one like per diner and ignores a client count', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Chicago');
    created.push(author, diner);
    await useApiAs(author);

    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Liked Tacos',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });

    const { data: posted, error } = await author.client
      .from('posts')
      .insert({
        user_id: author.id,
        receipt_id: receiptId,
        caption: 'Like this score',
        likes_count: 40,
      })
      .select('id, likes_count')
      .single();
    expect(error).toBeNull();
    expect(posted?.likes_count).toBe(0);
    const postId = posted?.id as string;

    const { error: likeError } = await author.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: author.id });
    expect(likeError).toBeNull();

    const { error: againError } = await author.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: author.id });
    expect(againError).not.toBeNull();

    const { error: strangerLike } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: diner.id });
    expect(strangerLike).toBeNull();

    const { error: spoof } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: author.id });
    expect(spoof).not.toBeNull();

    const { data: counted } = await author.client
      .from('posts')
      .select('likes_count')
      .eq('id', postId)
      .single();
    expect(counted?.likes_count).toBe(2);

    await author.client.from('posts').update({ likes_count: 99 }).eq('id', postId);
    const { data: unchanged } = await diner.client
      .from('posts')
      .select('likes_count')
      .eq('id', postId)
      .single();
    expect(unchanged?.likes_count).toBe(2);

    const { data: hidden } = await diner.client
      .from('post_likes')
      .select('post_id')
      .eq('post_id', postId);
    expect(hidden).toEqual([{ post_id: postId }]);

    const { error: removed } = await diner.client
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', diner.id);
    expect(removed).toBeNull();

    const { data: after } = await author.client
      .from('posts')
      .select('likes_count')
      .eq('id', postId)
      .single();
    expect(after?.likes_count).toBe(1);
  });
});
