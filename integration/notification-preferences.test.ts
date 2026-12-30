import { createDraftReceipt } from '@/lib/services/receipt';
import {
  exportUserData,
  fetchNotificationPreferences,
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  saveReceipt,
  setNotificationPreferences,
} from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('notification preferences and cleanup', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('defaults to on, skips disabled likes, and keeps moderation notices', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Austin');
    created.push(author, diner);

    await useApiAs(author);
    await expect(fetchNotificationPreferences(author.id)).resolves.toEqual(
      expect.objectContaining({
        likes: true,
        comments: true,
        follows: true,
        go_verdicts: true,
        bitter_trends: true,
        budget_reminders: true,
        saved_changes: true,
      }),
    );

    await setNotificationPreferences(author.id, {
      likes: false,
      comments: true,
      follows: true,
      go_verdicts: true,
      bitter_trends: true,
      budget_reminders: true,
      saved_changes: true,
    });

    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Pref Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });
    const { data: posted, error } = await author.client
      .from('posts')
      .insert({ user_id: author.id, receipt_id: receiptId, caption: 'Pref score' })
      .select('id')
      .single();
    expect(error).toBeNull();

    const { error: likeError } = await diner.client
      .from('post_likes')
      .insert({ post_id: posted?.id, user_id: diner.id });
    expect(likeError).toBeNull();
    const { error: commentError } = await diner.client
      .from('post_comments')
      .insert({ post_id: posted?.id, user_id: diner.id, body: 'Still on' });
    expect(commentError).toBeNull();

    await useApiAs(author);
    const notes = await fetchNotifications(author.id);
    expect(notes.map((note) => note.kind)).toEqual(['comment']);

    const { error: moderationInsert } = await service.from('notifications').insert({
      user_id: author.id,
      actor_id: null,
      kind: 'moderation',
    });
    expect(moderationInsert).toBeNull();
    const withModeration = await fetchNotifications(author.id);
    expect(withModeration.some((note) => note.kind === 'moderation')).toBe(true);

    const exported = await exportUserData(author.id);
    expect(exported.notification_preferences.likes).toBe(false);

    const { error: anonRead } = await diner.client
      .from('notification_preferences')
      .select('likes')
      .eq('user_id', author.id);
    expect(anonRead).toBeNull();
    const { data: stolen } = await diner.client
      .from('notification_preferences')
      .select('likes')
      .eq('user_id', author.id);
    expect(stolen).toEqual([]);
  });

  it('hides blocked actors, marks all read, and cleans old read rows', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Austin');
    created.push(author, diner);

    const { error: followError } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(followError).toBeNull();

    await useApiAs(author);
    await expect(fetchUnreadNotificationCount(author.id)).resolves.toBe(1);

    const { error: blockError } = await author.client.from('user_blocks').insert({
      blocker_id: author.id,
      blocked_id: diner.id,
    });
    expect(blockError).toBeNull();
    await expect(fetchNotifications(author.id)).resolves.toEqual([]);
    await expect(fetchUnreadNotificationCount(author.id)).resolves.toBe(0);

    const { error: unblock } = await author.client
      .from('user_blocks')
      .delete()
      .eq('blocker_id', author.id)
      .eq('blocked_id', diner.id);
    expect(unblock).toBeNull();
    await markAllNotificationsRead(author.id);
    await expect(fetchUnreadNotificationCount(author.id)).resolves.toBe(0);

    const notes = await fetchNotifications(author.id);
    expect(notes[0]?.read_at).not.toBeNull();
    const { error: oldRead } = await service.from('notifications').insert({
      user_id: author.id,
      actor_id: diner.id,
      kind: 'follow',
      read_at: '2020-01-01T00:00:00.000Z',
      created_at: '2020-01-01T00:00:00.000Z',
    });
    expect(oldRead).toBeNull();

    const denied = await author.client.rpc('cleanup_read_notifications');
    expect(denied.error).not.toBeNull();
    const cleaned = await service.rpc('cleanup_read_notifications');
    expect(cleaned.error).toBeNull();
    const leftover = await fetchNotifications(author.id);
    expect(leftover.every((note) => note.read_at != null && note.created_at > '2021-01-01')).toBe(true);
    expect(leftover.some((note) => note.created_at.startsWith('2020-'))).toBe(false);
  });

  it('rejects preference writes from another diner and anonymous callers', async () => {
    const author = await createTestUser('Austin');
    const diner = await createTestUser('Austin');
    created.push(author, diner);

    const { error: spoof } = await diner.client.rpc('set_my_notification_preferences', {
      p_likes: false,
      p_comments: false,
      p_follows: false,
      p_go_verdicts: false,
      p_bitter_trends: false,
      p_budget_reminders: false,
    });
    expect(spoof).toBeNull();
    await useApiAs(author);
    await expect(fetchNotificationPreferences(author.id)).resolves.toEqual(
      expect.objectContaining({ likes: true }),
    );

    const anon = author.client;
    await signOutApi();
    const { createClient } = await import('@supabase/supabase-js');
    const anonClient = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const denied = await anonClient.rpc('get_my_notification_preferences');
    expect(denied.error).not.toBeNull();
    void anon;
  });
});
