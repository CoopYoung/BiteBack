import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('deleting a community post', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the author delete a post and leaves a stranger delete as a no-op', async () => {
    const author = await createTestUser('Austin');
    const stranger = await createTestUser('Chicago');
    created.push(author, stranger);
    await useApiAs(author);

    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Delete Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });

    const { data: posted, error } = await author.client
      .from('posts')
      .insert({ user_id: author.id, receipt_id: receiptId, caption: 'Remove me' })
      .select('id')
      .single();
    expect(error).toBeNull();
    const postId = posted?.id as string;

    const { data: strangerDelete } = await stranger.client
      .from('posts')
      .delete()
      .eq('id', postId)
      .select('id');
    expect(strangerDelete).toEqual([]);

    const { data: still } = await author.client.from('posts').select('id').eq('id', postId);
    expect(still).toHaveLength(1);

    const { data: removed, error: removeError } = await author.client
      .from('posts')
      .delete()
      .eq('id', postId)
      .eq('user_id', author.id)
      .select('id');
    expect(removeError).toBeNull();
    expect(removed).toEqual([{ id: postId }]);
  });
});
