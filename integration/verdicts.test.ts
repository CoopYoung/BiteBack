import { createClient } from '@supabase/supabase-js';
import {
  fetchFriendsGoPicks,
  fetchNotifications,
  fetchOwnRestaurantVerdict,
  fetchRestaurantVerdictTally,
  saveReceipt,
  saveRestaurantVerdict,
  setFollow,
  setUserBlock,
} from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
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

async function saveScoredReceipt(
  user: TestUser,
  restaurant: string,
  city: string,
): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: 800,
    locationCity: city,
  });
  return receiptId;
}

describe('restaurant verdicts', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('derives keys from an owned receipt and rejects another diner receipt', async () => {
    const ada = await createTestUser('Austin');
    const sam = await createTestUser('Austin');
    created.push(ada, sam);
    const receiptId = await saveScoredReceipt(ada, 'Verdict Grill', 'Austin');
    const otherReceipt = await saveScoredReceipt(sam, 'Other Grill', 'Austin');

    await useApiAs(ada);
    const saved = await saveRestaurantVerdict({
      userId: ada.id,
      verdict: 'go',
      note: 'Crispy',
      receiptId,
      restaurantName: 'Ignored Name',
      city: 'Dallas',
    });
    expect(saved.restaurant_key).toBe('verdict grill');
    expect(saved.city_key).toBe('austin');
    expect(saved.caption).toBe('Crispy');

    const { error: spoof } = await ada.client.from('posts').insert({
      user_id: ada.id,
      receipt_id: otherReceipt,
      verdict: 'avoid',
      restaurant_name: 'Nope',
      city: 'Austin',
    });
    expect(spoof).not.toBeNull();
  });

  it('keeps one verdict per diner per restaurant and allows an edit', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    await useApiAs(ada);
    const first = await saveRestaurantVerdict({
      userId: ada.id,
      verdict: 'go',
      restaurantName: 'One Spot',
      city: 'Austin',
    });
    const edited = await saveRestaurantVerdict({
      userId: ada.id,
      verdict: 'avoid',
      note: 'Changed my mind',
      restaurantName: 'One Spot',
      city: 'Austin',
    });
    expect(edited.id).toBe(first.id);
    expect(edited.verdict).toBe('avoid');
    const mine = await fetchOwnRestaurantVerdict(ada.id, 'One Spot', 'Austin');
    expect(mine?.verdict).toBe('avoid');

    const { error: duplicate } = await ada.client.from('posts').insert({
      user_id: ada.id,
      verdict: 'go',
      restaurant_name: 'One Spot',
      city: 'Austin',
    });
    expect(duplicate).not.toBeNull();
  });

  it('rate-limits the twenty-first verdict insert in an hour', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    await useApiAs(ada);
    for (let index = 0; index < 20; index += 1) {
      await saveRestaurantVerdict({
        userId: ada.id,
        verdict: 'go',
        restaurantName: `Rate Spot ${index}`,
        city: 'Austin',
      });
    }
    await expect(
      saveRestaurantVerdict({
        userId: ada.id,
        verdict: 'go',
        restaurantName: 'Rate Spot 20',
        city: 'Austin',
      }),
    ).rejects.toThrow(/Too many writes/);
  });

  it('excludes hidden authors and blocked diners from the tally', async () => {
    const viewer = await createTestUser('Austin');
    const goDiner = await createTestUser('Austin');
    const avoidDiner = await createTestUser('Austin');
    const hiddenDiner = await createTestUser('Austin');
    created.push(viewer, goDiner, avoidDiner, hiddenDiner);

    await useApiAs(goDiner);
    await saveRestaurantVerdict({
      userId: goDiner.id,
      verdict: 'go',
      restaurantName: 'Tally House',
      city: 'Austin',
    });
    await useApiAs(avoidDiner);
    await saveRestaurantVerdict({
      userId: avoidDiner.id,
      verdict: 'avoid',
      restaurantName: 'Tally House',
      city: 'Austin',
    });
    await useApiAs(hiddenDiner);
    await saveRestaurantVerdict({
      userId: hiddenDiner.id,
      verdict: 'go',
      restaurantName: 'Tally House',
      city: 'Austin',
    });

    const reporters = [viewer, goDiner, avoidDiner];
    for (const reporter of reporters) {
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'user',
        target_id: hiddenDiner.id,
        reason: 'spam',
      });
      expect(inserted.error).toBeNull();
    }

    await useApiAs(viewer);
    await expect(fetchRestaurantVerdictTally('Tally House', 'Austin')).resolves.toEqual({
      goCount: 1,
      avoidCount: 1,
      totalCount: 2,
      goPct: 50,
    });

    await setUserBlock(viewer.id, avoidDiner.id, true);
    await expect(fetchRestaurantVerdictTally('Tally House', 'Austin')).resolves.toEqual({
      goCount: 1,
      avoidCount: 0,
      totalCount: 1,
      goPct: 100,
    });
  });

  it('lists friends Go picks in the selected city', async () => {
    const viewer = await createTestUser('Austin');
    const friend = await createTestUser('Austin');
    const stranger = await createTestUser('Austin');
    created.push(viewer, friend, stranger);

    await useApiAs(friend);
    await saveRestaurantVerdict({
      userId: friend.id,
      verdict: 'go',
      restaurantName: 'Friend Cafe',
      city: 'Austin',
    });
    await useApiAs(stranger);
    await saveRestaurantVerdict({
      userId: stranger.id,
      verdict: 'go',
      restaurantName: 'Stranger Cafe',
      city: 'Austin',
    });

    await useApiAs(viewer);
    await setFollow(viewer.id, friend.id, true);
    const picks = await fetchFriendsGoPicks('Austin');
    expect(picks.map((row) => row.restaurantKey)).toEqual(['friend cafe']);
    expect(picks[0]?.goCount).toBe(1);
  });

  it('notifies a follower in the same city and keeps notifications recipient-only', async () => {
    const actor = await createTestUser('Austin');
    const follower = await createTestUser('Austin');
    const otherCity = await createTestUser('Chicago');
    const stranger = await createTestUser('Austin');
    created.push(actor, follower, otherCity, stranger);

    await useApiAs(follower);
    await setFollow(follower.id, actor.id, true);
    await useApiAs(otherCity);
    await setFollow(otherCity.id, actor.id, true);

    await useApiAs(actor);
    const saved = await saveRestaurantVerdict({
      userId: actor.id,
      verdict: 'go',
      restaurantName: 'Notify Cafe',
      city: 'Austin',
    });

    await useApiAs(follower);
    const notes = await fetchNotifications(follower.id);
    expect(notes.some((note) => note.kind === 'go_verdict' && note.post_id === saved.id)).toBe(true);

    await useApiAs(otherCity);
    const chicago = await fetchNotifications(otherCity.id);
    expect(chicago.some((note) => note.kind === 'go_verdict')).toBe(false);

    const { data: leaked, error } = await stranger.client
      .from('notifications')
      .select('id')
      .eq('user_id', follower.id);
    expect(error).toBeNull();
    expect(leaked ?? []).toEqual([]);

    const anon = anonClient();
    const { data: anonRows, error: anonError } = await anon.from('notifications').select('id');
    expect(anonError).not.toBeNull();
    expect(anonRows ?? []).toEqual([]);

    const { error: insertError } = await follower.client.from('notifications').insert({
      user_id: follower.id,
      actor_id: actor.id,
      kind: 'go_verdict',
      post_id: saved.id,
    });
    expect(insertError).not.toBeNull();
  });

  it('alerts a follower once per verdict even when the author toggles Avoid and Go', async () => {
    const actor = await createTestUser('Austin');
    const follower = await createTestUser('Austin');
    created.push(actor, follower);
    await useApiAs(follower);
    await setFollow(follower.id, actor.id, true);

    await useApiAs(actor);
    const saved = await saveRestaurantVerdict({
      userId: actor.id,
      verdict: 'go',
      restaurantName: 'Toggle Cafe',
      city: 'Austin',
    });
    const goNotes = async () => {
      const { data, error } = await service
        .from('notifications')
        .select('id')
        .eq('user_id', follower.id)
        .eq('kind', 'go_verdict')
        .eq('post_id', saved.id);
      expect(error).toBeNull();
      return data ?? [];
    };
    const first = await goNotes();
    expect(first).toHaveLength(1);

    for (let i = 0; i < 3; i += 1) {
      await saveRestaurantVerdict({
        userId: actor.id,
        verdict: 'avoid',
        restaurantName: 'Toggle Cafe',
        city: 'Austin',
      });
      expect(await goNotes()).toHaveLength(0);
      await saveRestaurantVerdict({
        userId: actor.id,
        verdict: 'go',
        restaurantName: 'Toggle Cafe',
        city: 'Austin',
      });
      expect(await goNotes()).toHaveLength(0);
    }

    const { error: logReadError } = await follower.client.from('go_verdict_notices').select('post_id');
    expect(logReadError).not.toBeNull();
  });

  it('blocks deleting a hidden verdict and posting a replacement', async () => {
    const author = await createTestUser('Austin');
    const moderator = await createTestUser('Chicago');
    created.push(author, moderator);
    const { error: roleError } = await service
      .from('user_roles')
      .insert({ user_id: moderator.id, role: 'moderator' });
    expect(roleError).toBeNull();

    await useApiAs(author);
    const saved = await saveRestaurantVerdict({
      userId: author.id,
      verdict: 'avoid',
      restaurantName: 'Hidden Cafe',
      city: 'Austin',
    });
    const hidden = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'post',
      p_target_id: saved.id,
    });
    expect(hidden.error).toBeNull();
    const { data: hiddenRow } = await service
      .from('posts')
      .select('hidden_at, verdict, user_id')
      .eq('id', saved.id)
      .single();
    expect(hiddenRow?.hidden_at).toBeTruthy();
    expect(hiddenRow?.verdict).toBe('avoid');
    expect(hiddenRow?.user_id).toBe(author.id);

    const { error: deleteError } = await author.client.from('posts').delete().eq('id', saved.id);
    expect(deleteError).not.toBeNull();
    const { data: stillThere } = await service.from('posts').select('id').eq('id', saved.id);
    expect(stillThere).toHaveLength(1);

    const { error: replaceError } = await author.client.from('posts').insert({
      user_id: author.id,
      verdict: 'go',
      restaurant_name: 'Hidden Cafe',
      city: 'Austin',
    });
    expect(replaceError).not.toBeNull();
  });

  it('ignores client created_at and counter values on posts', async () => {
    const author = await createTestUser('Austin');
    created.push(author);
    const past = '2020-01-01T00:00:00.000Z';
    const { data, error } = await author.client
      .from('posts')
      .insert({
        user_id: author.id,
        caption: 'Stamp me',
        created_at: past,
        likes_count: 9,
        comments_count: 8,
        shares_count: 7,
      })
      .select('id, created_at, likes_count, comments_count, shares_count')
      .single();
    expect(error).toBeNull();
    expect(data?.created_at).not.toBe(past);
    expect(new Date(data?.created_at as string).getTime()).toBeGreaterThan(Date.parse('2026-01-01'));
    expect(data?.likes_count).toBe(0);
    expect(data?.comments_count).toBe(0);
    expect(data?.shares_count).toBe(0);

    await useApiAs(author);
    const verdict = await saveRestaurantVerdict({
      userId: author.id,
      verdict: 'go',
      restaurantName: 'Stamp Cafe',
      city: 'Austin',
    });
    const { data: before } = await author.client
      .from('posts')
      .select('created_at')
      .eq('id', verdict.id)
      .single();
    await saveRestaurantVerdict({
      userId: author.id,
      verdict: 'avoid',
      restaurantName: 'Stamp Cafe',
      city: 'Austin',
    });
    const { data: after } = await author.client
      .from('posts')
      .select('created_at')
      .eq('id', verdict.id)
      .single();
    expect(after?.created_at).toBe(before?.created_at);
  });

  it('caps Go notification fan-out at 500 newest follows', async () => {
    const { data, error } = await service.rpc('go_verdict_notify_fanout');
    expect(error).toBeNull();
    expect(data).toBe(500);
  });

  it('skips a Go notification when the follower blocked the author', async () => {
    const actor = await createTestUser('Austin');
    const follower = await createTestUser('Austin');
    created.push(actor, follower);
    await useApiAs(follower);
    await setFollow(follower.id, actor.id, true);
    await setUserBlock(follower.id, actor.id, true);
    await useApiAs(actor);
    await saveRestaurantVerdict({
      userId: actor.id,
      verdict: 'go',
      restaurantName: 'Blocked Cafe',
      city: 'Austin',
    });
    await useApiAs(follower);
    const notes = await fetchNotifications(follower.id);
    expect(notes.some((note) => note.kind === 'go_verdict')).toBe(false);
  });
});
