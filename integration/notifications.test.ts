import { createDraftReceipt } from '@/lib/services/receipt';
import { fetchNotifications, fetchUnreadNotificationCount, markNotificationsRead, saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('notifications', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('notifies the author and ignores their own like', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Chicago');
    created.push(author, diner);

    await useApiAs(author);
    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Alert Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });
    const { data: posted, error } = await author.client
      .from('posts')
      .insert({ user_id: author.id, receipt_id: receiptId, caption: 'Alert score' })
      .select('id')
      .single();
    expect(error).toBeNull();
    const postId = posted?.id as string;

    const { error: ownLike } = await author.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: author.id });
    expect(ownLike).toBeNull();

    const { error: likeError } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: diner.id });
    expect(likeError).toBeNull();
    const { error: commentError } = await diner.client
      .from('post_comments')
      .insert({ post_id: postId, user_id: diner.id, body: 'Nice score' });
    expect(commentError).toBeNull();
    const { error: followError } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(followError).toBeNull();

    await useApiAs(author);
    const notes = await fetchNotifications(author.id);
    expect(notes.map((note) => note.kind).sort()).toEqual(['comment', 'follow', 'like']);
    expect(notes.every((note) => note.actor_name === diner.username)).toBe(true);
    await expect(fetchUnreadNotificationCount(author.id)).resolves.toBe(3);

    const { data: hidden } = await diner.client.from('notifications').select('id').eq('user_id', author.id);
    expect(hidden).toEqual([]);

    const { error: spoof } = await diner.client.from('notifications').insert({
      user_id: author.id,
      actor_id: diner.id,
      kind: 'follow',
    });
    expect(spoof).not.toBeNull();

    await markNotificationsRead(
      author.id,
      notes.map((note) => note.id)
    );
    await expect(fetchUnreadNotificationCount(author.id)).resolves.toBe(0);
    const after = await fetchNotifications(author.id);
    expect(after.every((note) => note.read_at != null)).toBe(true);

    const { error: rewrite } = await author.client
      .from('notifications')
      .update({ kind: 'follow', read_at: null })
      .eq('id', after[0]?.id as string);
    expect(rewrite).toBeNull();
    const locked = await fetchNotifications(author.id);
    expect(locked.find((note) => note.id === after[0]?.id)?.kind).toBe(after[0]?.kind);
    expect(locked.find((note) => note.id === after[0]?.id)?.read_at).not.toBeNull();

    const { error: unlike } = await diner.client
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', diner.id);
    expect(unlike).toBeNull();
    const { error: relike } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: diner.id });
    expect(relike).toBeNull();
    await useApiAs(author);
    const again = await fetchNotifications(author.id);
    expect(again.filter((note) => note.kind === 'like')).toHaveLength(1);
  });

  it('blocks another diner from updating an alert and cleans up on unlike, delete, and account removal', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Chicago');
    created.push(author, diner);

    await useApiAs(author);
    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Cleanup Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });
    const { data: posted, error } = await author.client
      .from('posts')
      .insert({ user_id: author.id, receipt_id: receiptId, caption: 'Cleanup score' })
      .select('id')
      .single();
    expect(error).toBeNull();
    const postId = posted?.id as string;

    const { error: likeError } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: diner.id });
    expect(likeError).toBeNull();
    const { error: followError } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(followError).toBeNull();
    const { data: comment, error: commentError } = await diner.client
      .from('post_comments')
      .insert({ post_id: postId, user_id: diner.id, body: 'Cleanup comment' })
      .select('id')
      .single();
    expect(commentError).toBeNull();

    await useApiAs(author);
    const unread = await fetchNotifications(author.id);
    expect(unread).toHaveLength(3);

    const { data: hijack } = await diner.client
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', unread[0]?.id as string)
      .select('id');
    expect(hijack).toEqual([]);

    const { error: unlike } = await diner.client
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', diner.id);
    expect(unlike).toBeNull();
    const { error: unfollow } = await diner.client
      .from('user_follows')
      .delete()
      .eq('follower_id', diner.id)
      .eq('following_id', author.id);
    expect(unfollow).toBeNull();
    const { error: uncomment } = await diner.client
      .from('post_comments')
      .delete()
      .eq('id', comment?.id as string);
    expect(uncomment).toBeNull();

    await useApiAs(author);
    await expect(fetchNotifications(author.id)).resolves.toEqual([]);

    const { error: relike } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: diner.id });
    expect(relike).toBeNull();
    await useApiAs(author);
    await expect(fetchNotifications(author.id)).resolves.toEqual([]);

    const { error: unlikeAgain } = await diner.client
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', diner.id);
    expect(unlikeAgain).toBeNull();

    await service.from('notification_dedupe').delete().eq('user_id', author.id);
    const { error: relikeAfterWindow } = await diner.client
      .from('post_likes')
      .insert({ post_id: postId, user_id: diner.id });
    expect(relikeAfterWindow).toBeNull();
    await useApiAs(author);
    const liked = await fetchNotifications(author.id);
    expect(liked.map((note) => note.kind)).toEqual(['like']);
    await markNotificationsRead(
      author.id,
      liked.map((note) => note.id)
    );

    const { error: unlikeRead } = await diner.client
      .from('post_likes')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', diner.id);
    expect(unlikeRead).toBeNull();
    await useApiAs(author);
    const kept = await fetchNotifications(author.id);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.read_at).not.toBeNull();

    const { data: deletedPosts, error: deletePost } = await author.client
      .from('posts')
      .delete()
      .eq('id', postId)
      .select('id');
    expect(deletePost).toBeNull();
    expect(deletedPosts).toHaveLength(1);
    await useApiAs(author);
    const keptAfterPost = await fetchNotifications(author.id);
    expect(keptAfterPost).toHaveLength(1);
    expect(keptAfterPost[0]?.kind).toBe('like');
    expect(keptAfterPost[0]?.post_id).toBeNull();
    expect(keptAfterPost[0]?.post_missing).toBe(true);

    await service.from('notification_dedupe').delete().eq('user_id', author.id);
    const { error: followAgain } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(followAgain).toBeNull();
    const { data: followNote } = await service
      .from('notifications')
      .select('id, kind')
      .eq('user_id', author.id);
    expect(followNote?.map((row) => row.kind).sort()).toEqual(['follow', 'like']);

    await useApiAs(diner);
    const { deleteOwnAccount } = await import('@/lib/api');
    await deleteOwnAccount();
    created.splice(
      created.findIndex((user) => user.id === diner.id),
      1
    );
    const { data: afterActor } = await service
      .from('notifications')
      .select('id')
      .eq('actor_id', diner.id);
    expect(afterActor).toEqual([]);
  });
});
