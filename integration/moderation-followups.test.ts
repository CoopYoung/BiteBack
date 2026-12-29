import {
  decideContentAppeal,
  fetchModerationActions,
  fetchNotifications,
  fetchOpenAppealQueue,
  fetchOwnAppeals,
  hideContentTarget,
  submitContentAppeal,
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

describe('moderation follow-ups', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('notifies the author once per hide, hides reporter identity, and writes the log', async () => {
    const author = await createTestUser('Austin');
    const moderator = await createTestUser('Austin');
    created.push(author, moderator);
    await makeModerator(moderator);

    const { data: review, error } = await author.client
      .from('restaurant_reviews')
      .insert({
        user_id: author.id,
        restaurant_name: 'Crowd Kitchen',
        restaurant_key: 'crowd kitchen',
        rating: 4,
        body: 'Fast lunch',
      })
      .select('id')
      .single();
    expect(error).toBeNull();

    await useApiAs(moderator);
    await hideContentTarget('review', review?.id as string);
    await hideContentTarget('review', review?.id as string);

    await useApiAs(author);
    const notes = await fetchNotifications(author.id);
    const hidden = notes.filter((note) => note.kind === 'content_hidden');
    expect(hidden).toHaveLength(1);
    expect(hidden[0]?.body).toBe(
      'Your review of Crowd Kitchen was hidden by a moderator. You can appeal.',
    );
    expect(JSON.stringify(hidden[0])).not.toMatch(/reporter/i);

    const ownLog = await author.client.from('moderation_actions').select('id');
    expect(ownLog.data ?? []).toHaveLength(0);
    const denied = await author.client.rpc('list_moderation_actions', {
      p_action: null,
      p_target_type: null,
      p_limit: 20,
      p_offset: 0,
    });
    expect(denied.error).not.toBeNull();

    await useApiAs(moderator);
    const log = await fetchModerationActions('hide', 'review');
    const hideRow = log.find((row) => row.target_id === review?.id);
    expect(hideRow).toBeTruthy();
    expect(hideRow?.actor_id).toBe(moderator.id);
    expect(hideRow?.actor_name).toBe(moderator.username);
    expect(hideRow?.target_preview).toBe('Fast lunch');
    expect(hideRow?.restaurant_name).toBe('Crowd Kitchen');
    expect(hideRow?.target_available).toBe(true);

    const mutate = await moderator.client
      .from('moderation_actions')
      .update({ reason: 'changed' })
      .eq('target_id', review?.id as string);
    expect(mutate.error).not.toBeNull();
    const removed = await moderator.client
      .from('moderation_actions')
      .delete()
      .eq('target_id', review?.id as string);
    expect(removed.error).not.toBeNull();
  });

  it('lets an author appeal once, keeps other appeals private, and records the decision', async () => {
    const author = await createTestUser('Austin');
    const other = await createTestUser('Dallas');
    const moderator = await createTestUser('Austin');
    created.push(author, other, moderator);
    await makeModerator(moderator);

    const { data: review } = await author.client
      .from('restaurant_reviews')
      .insert({
        user_id: author.id,
        restaurant_name: 'Appeal Cafe',
        restaurant_key: 'appeal cafe',
        rating: 5,
        body: 'Hidden later',
      })
      .select('id')
      .single();

    await useApiAs(moderator);
    await hideContentTarget('review', review?.id as string);

    await useApiAs(author);
    const appeal = await submitContentAppeal({
      targetType: 'review',
      targetId: review?.id as string,
      reason: 'This was a real visit.',
    });
    await expect(
      submitContentAppeal({
        targetType: 'review',
        targetId: review?.id as string,
        reason: 'Trying again',
      }),
    ).rejects.toThrow(/already appealed|duplicate|unique/i);

    const mine = await fetchOwnAppeals();
    expect(mine.map((row) => row.id)).toEqual([appeal.id]);

    const otherRead = await other.client.from('content_appeals').select('id').eq('id', appeal.id);
    expect(otherRead.data ?? []).toHaveLength(0);
    const otherQueue = await other.client.rpc('list_open_content_appeals', { p_limit: 20, p_offset: 0 });
    expect(otherQueue.error).not.toBeNull();

    const anon = anonClient();
    const anonAppeal = await anon.rpc('submit_content_appeal', {
      p_target_type: 'review',
      p_target_id: review?.id,
      p_reason: 'Please restore',
    });
    expect(anonAppeal.error).not.toBeNull();

    await useApiAs(moderator);
    const queue = await fetchOpenAppealQueue();
    expect(queue.some((row) => row.id === appeal.id)).toBe(true);
    await decideContentAppeal(appeal.id, 'restored', 'Restored after review');

    await useApiAs(author);
    const notes = await fetchNotifications(author.id);
    expect(notes.some((note) => note.kind === 'appeal_restored')).toBe(true);
    const visible = await author.client
      .from('restaurant_reviews')
      .select('hidden_at')
      .eq('id', review?.id as string)
      .single();
    expect(visible.data?.hidden_at).toBeNull();

    await useApiAs(moderator);
    const log = await fetchModerationActions('appeal_restore', 'appeal');
    expect(log.some((row) => row.target_id === appeal.id)).toBe(true);
    await unhideContentTarget('review', review?.id as string);
  });

  it('auto-hides after three reports and notifies the author once', async () => {
    const author = await createTestUser('Austin');
    const reporters = await Promise.all([
      createTestUser('Austin'),
      createTestUser('Dallas'),
      createTestUser('Chicago'),
    ]);
    created.push(author, ...reporters);

    const { data: post } = await author.client
      .from('posts')
      .insert({ user_id: author.id, caption: 'Reported score' })
      .select('id')
      .single();

    for (const reporter of reporters) {
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'post',
        target_id: post?.id,
        reason: 'spam',
      });
      expect(inserted.error).toBeNull();
    }

    await useApiAs(author);
    const notes = await fetchNotifications(author.id);
    const hidden = notes.filter((note) => note.kind === 'content_hidden');
    expect(hidden).toHaveLength(1);
    expect(hidden[0]?.body).toBe('Your post was hidden for spam. You can appeal.');
    expect(hidden[0]?.actor_id).toBe(author.id);

    const log = await service
      .from('moderation_actions')
      .select('actor_id, automatic, actor_deleted, action')
      .eq('target_id', post?.id as string)
      .eq('action', 'hide');
    expect(log.data).toHaveLength(1);
    expect(log.data?.[0]?.actor_id).toBeNull();
    expect(log.data?.[0]?.automatic).toBe(true);
    expect(log.data?.[0]?.actor_deleted).toBe(false);
  });
});


describe('moderation log and account deletion', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets a moderator delete their own account and logs the role removal', async () => {
    const moderator = await createTestUser('Austin');
    created.push(moderator);
    await makeModerator(moderator);

    await useApiAs(moderator);
    const { deleteOwnAccount } = await import('@/lib/api');
    await expect(deleteOwnAccount()).resolves.toBeUndefined();

    const gone = await service.from('users').select('id').eq('id', moderator.id);
    expect(gone.data ?? []).toHaveLength(0);
    const role = await service.from('user_roles').select('user_id').eq('user_id', moderator.id);
    expect(role.data ?? []).toHaveLength(0);

    const log = await service
      .from('moderation_actions')
      .select('actor_id, automatic, actor_deleted, action, target_type, target_id')
      .eq('target_id', moderator.id)
      .eq('action', 'role_revoke');
    expect(log.error).toBeNull();
    expect(log.data).toHaveLength(1);
    expect(log.data?.[0]?.actor_id).toBeNull();
    expect(log.data?.[0]?.automatic).toBe(false);
    expect(log.data?.[0]?.actor_deleted).toBe(true);
    expect(log.data?.[0]?.target_type).toBe('user');
  });

  it('still records the moderator as actor when they hide content', async () => {
    const author = await createTestUser('Austin');
    const moderator = await createTestUser('Austin');
    created.push(author, moderator);
    await makeModerator(moderator);

    const { data: review, error } = await author.client
      .from('restaurant_reviews')
      .insert({
        user_id: author.id,
        restaurant_name: 'Actor Cafe',
        restaurant_key: 'actor cafe',
        rating: 3,
        body: 'Actor check',
      })
      .select('id')
      .single();
    expect(error).toBeNull();

    await useApiAs(moderator);
    await hideContentTarget('review', review?.id as string);

    const log = await service
      .from('moderation_actions')
      .select('actor_id, action')
      .eq('target_id', review?.id as string)
      .eq('action', 'hide');
    expect(log.data).toHaveLength(1);
    expect(log.data?.[0]?.actor_id).toBe(moderator.id);
  });
});
