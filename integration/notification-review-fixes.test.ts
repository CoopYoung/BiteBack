import { createDraftReceipt } from '@/lib/services/receipt';
import {
  fetchNotifications,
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

describe('notification review fixes', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it.each([true, false])('notifies saved diners when a score refresh changes a band (scoped: %s)', async (scoped) => {
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser('Austin')));
    const diner = await createTestUser('Austin');
    const muted = await createTestUser('Austin');
    created.push(...authors, diner, muted);

    const city = authors[0]!.username;
    const name = 'Trend ' + authors[0]!.username;
    for (const author of authors) {
      await useApiAs(author);
      const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
      await saveReceipt(receiptId, author.id, {
        restaurantName: name,
        subtotal: 8,
        total: 10,
        totalCalories: 1000,
        locationCity: city,
      });
    }

    await useApiAs(muted);
    await setNotificationPreferences(muted.id, {
      likes: true,
      comments: true,
      follows: true,
      go_verdicts: true,
      bitter_trends: false,
      budget_reminders: true,
      saved_changes: true,
    });

    const { data: score, error: scoreError } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key, band')
      .eq('restaurant_name', name)
      .single();
    expect(scoreError).toBeNull();

    const favorite = await service.from('restaurant_favorites').insert(
      [diner, muted].map((user) => ({
        user_id: user.id,
        restaurant_key: score!.restaurant_key,
        restaurant_name: name,
      })),
    );
    expect(favorite.error).toBeNull();

    const flipped = score!.band === 'sweet' ? 'bitter' : 'sweet';
    const watch = await service
      .from('saved_item_watch')
      .update({ last_band: flipped })
      .eq('restaurant_key', score!.restaurant_key)
      .in('user_id', [diner.id, muted.id]);
    expect(watch.error).toBeNull();
    await service.from('notifications').delete().eq('user_id', diner.id);
    await service.from('notification_dedupe').delete().eq('user_id', diner.id);

    const args = scoped ? { p_city_keys: [score!.city_key] } : {};
    const refreshed = await service.rpc('refresh_bitter_scores', args);
    expect(refreshed.error).toBeNull();
    await useApiAs(diner);
    const notes = await fetchNotifications(diner.id, 30);
    expect(notes.map((note) => [note.kind, note.restaurant_name])).toEqual([['bitter_trend', name]]);

    expect((await service.rpc('refresh_bitter_scores', args)).error).toBeNull();
    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(1);
    await useApiAs(muted);
    expect(await fetchNotifications(muted.id, 30)).toHaveLength(0);
  });

  it('keeps moderation notices visible after blocking and removes deleted actor dedupe data', async () => {
    const owner = await createTestUser('Austin');
    const actor = await createTestUser('Austin');
    created.push(owner, actor);

    const follow = await actor.client.from('user_follows').insert({
      follower_id: actor.id,
      following_id: owner.id,
    });
    expect(follow.error).toBeNull();

    const notice = await service.from('notifications').insert({
      user_id: owner.id,
      actor_id: actor.id,
      kind: 'content_hidden',
      body: 'Your content was hidden. You can appeal.',
    });
    expect(notice.error).toBeNull();
    const block = await owner.client.from('user_blocks').insert({
      blocker_id: owner.id,
      blocked_id: actor.id,
    });
    expect(block.error).toBeNull();

    await useApiAs(owner);
    const notes = await fetchNotifications(owner.id, 30);
    expect(notes.map((note) => note.kind)).toEqual(['content_hidden']);
    expect(notes[0]?.actor_name).toBe('BiteBack');

    await removeUser(actor.id);
    const { data, error } = await service
      .from('notification_dedupe')
      .select('actor_key')
      .eq('actor_key', actor.id);
    expect(error).toBeNull();
    expect(data).toEqual([]);
  });
});
