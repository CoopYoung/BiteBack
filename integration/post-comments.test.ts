import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('community post comments', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('keeps the author name, recounts, and ignores a client count', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Chicago');
    created.push(author, diner);
    await useApiAs(author);

    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Comment Tacos',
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
        caption: 'Comment on this score',
        comments_count: 9,
      })
      .select('id, comments_count, author:users!posts_user_id_fkey(display_name)')
      .single();
    expect(error).toBeNull();
    expect(posted?.comments_count).toBe(0);
    const joined = posted?.author as { display_name?: string } | { display_name?: string }[] | null;
    const authorRow = Array.isArray(joined) ? joined[0] : joined;
    expect(authorRow?.display_name).toBe(author.username);
    const postId = posted?.id as string;

    const { data: comment, error: commentError } = await author.client
      .from('post_comments')
      .insert({
        post_id: postId,
        user_id: author.id,
        body: '  Worth it  ',
        display_name: 'Not the author',
      })
      .select('body, display_name')
      .single();
    expect(commentError).toBeNull();
    expect(comment?.body).toBe('Worth it');
    expect(comment?.display_name).toBe(author.username);

    const longBody = 'x'.repeat(300);
    const { data: longComment, error: longError } = await diner.client
      .from('post_comments')
      .insert({ post_id: postId, user_id: diner.id, body: longBody })
      .select('body')
      .single();
    expect(longError).toBeNull();
    expect(longComment?.body).toHaveLength(280);

    const { error: blankError } = await diner.client
      .from('post_comments')
      .insert({ post_id: postId, user_id: diner.id, body: '   ' });
    expect(blankError).not.toBeNull();

    const { error: spoof } = await diner.client
      .from('post_comments')
      .insert({ post_id: postId, user_id: author.id, body: 'spoof' });
    expect(spoof).not.toBeNull();

    const { data: counted } = await diner.client
      .from('posts')
      .select('comments_count')
      .eq('id', postId)
      .single();
    expect(counted?.comments_count).toBe(2);

    await author.client.from('posts').update({ comments_count: 99 }).eq('id', postId);
    const { data: unchanged } = await diner.client
      .from('posts')
      .select('comments_count')
      .eq('id', postId)
      .single();
    expect(unchanged?.comments_count).toBe(2);

    const { data: visible } = await diner.client
      .from('post_comments')
      .select('id, user_id')
      .eq('post_id', postId);
    expect(visible).toHaveLength(2);
    const authorComment = visible?.find((row) => row.user_id === author.id);

    const { error: strangerDelete } = await diner.client
      .from('post_comments')
      .delete()
      .eq('id', authorComment?.id as string);
    const { data: stillThere } = await author.client
      .from('post_comments')
      .select('id')
      .eq('id', authorComment?.id as string);
    expect(strangerDelete).toBeNull();
    expect(stillThere).toHaveLength(1);

    const { error: removed } = await author.client
      .from('post_comments')
      .delete()
      .eq('id', authorComment?.id as string);
    expect(removed).toBeNull();
    const { data: afterDelete } = await diner.client
      .from('posts')
      .select('comments_count')
      .eq('id', postId)
      .single();
    expect(afterDelete?.comments_count).toBe(1);
  });
});
