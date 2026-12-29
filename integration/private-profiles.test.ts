import { createDraftReceipt } from '@/lib/services/receipt';
import {
  fetchDinerProfile,
  fetchLeaderboard,
  fetchNotifications,
  fetchOwnProfile,
  fetchRecentPosts,
  saveReceipt,
  updateUserProfile,
} from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('private profile columns', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the owner read private fields and blocks another diner', async () => {
    const owner = await createTestUser('Austin');
    const viewer = await createTestUser('Chicago');
    created.push(owner, viewer);

    const { error: secretError } = await owner.client
      .from('users')
      .update({
        bio: 'secret bio',
        is_premium: true,
        dietary_preferences: { vegan: true, vegetarian: false, keto: false, allergies: ['peanuts'] },
      })
      .eq('id', owner.id);
    expect(secretError).toBeNull();

    await useApiAs(owner);
    const own = await fetchOwnProfile();
    expect(own?.id).toBe(owner.id);
    expect(own?.bio).toBe('secret bio');
    expect(own?.dietary_preferences?.vegan).toBe(true);
    expect(own?.is_premium).toBe(false);

    const renamed = await updateUserProfile(owner.id, { display_name: 'Ada Owner' });
    expect(renamed.display_name).toBe('Ada Owner');
    expect(renamed.bio).toBe('secret bio');

    const { data: leaked, error: leakError } = await viewer.client
      .from('users')
      .select('bio, dietary_preferences, is_premium')
      .eq('id', owner.id);
    expect(leakError).not.toBeNull();
    expect(leaked).toBeNull();

    const { data: publicRow, error: publicError } = await viewer.client
      .from('users')
      .select('id, display_name, city, best_value_score, total_scans')
      .eq('id', owner.id)
      .single();
    expect(publicError).toBeNull();
    expect(publicRow?.display_name).toBe('Ada Owner');

    await useApiAs(owner);
    const receiptId = await createDraftReceipt(owner.id, 'file:///private.jpg');
    await saveReceipt(receiptId, owner.id, {
      restaurantName: 'Private Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 2000,
      locationCity: 'Austin',
    });
    const { error: postError } = await owner.client.from('posts').insert({
      user_id: owner.id,
      receipt_id: receiptId,
      caption: 'Public score',
    });
    expect(postError).toBeNull();
    const { data: post } = await owner.client
      .from('posts')
      .select('id')
      .eq('user_id', owner.id)
      .single();
    const { error: likeError } = await viewer.client.from('post_likes').insert({
      post_id: post?.id as string,
      user_id: viewer.id,
    });
    expect(likeError).toBeNull();

    await useApiAs(viewer);
    const card = await fetchDinerProfile(owner.id);
    expect(card.display_name).toBe('Ada Owner');
    expect(card).not.toHaveProperty('bio');
    expect(card).not.toHaveProperty('is_premium');
    expect(card).not.toHaveProperty('dietary_preferences');

    const feed = await fetchRecentPosts(20);
    expect(feed.some((row) => row.author_name === 'Ada Owner')).toBe(true);

    const board = await fetchLeaderboard('alltime', 50, 'Austin');
    expect(board.some((entry) => entry.user.id === owner.id)).toBe(true);
    expect(board.find((entry) => entry.user.id === owner.id)?.user).not.toHaveProperty('bio');

    await useApiAs(owner);
    const notes = await fetchNotifications(owner.id);
    expect(notes[0]?.actor_name).toBe(viewer.username);
  });
});
