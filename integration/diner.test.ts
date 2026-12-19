import { createDraftReceipt } from '@/lib/services/receipt';
import { fetchDinerPosts, fetchDinerProfile, fetchFollowCounts, saveReceipt, setFollow } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('public diner page', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets another diner read the public card and shared posts', async () => {
    const author = await createTestUser('Austin');
    const viewer = await createTestUser('Chicago');
    created.push(author, viewer);

    await useApiAs(author);
    const receiptId = await createDraftReceipt(author.id, 'file:///private.jpg');
    await saveReceipt(receiptId, author.id, {
      restaurantName: 'Diner Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 2000,
      locationCity: 'Austin',
    });
    const { error } = await author.client.from('posts').insert({
      user_id: author.id,
      receipt_id: receiptId,
      caption: 'Public score',
    });
    expect(error).toBeNull();

    await useApiAs(viewer);
    const profile = await fetchDinerProfile(author.id);
    expect(profile.display_name).toBe(author.username);
    expect(profile.city).toBe('Austin');
    expect(profile).not.toHaveProperty('dietary_preferences');
    expect(profile).not.toHaveProperty('bio');

    const posts = await fetchDinerPosts(author.id);
    expect(posts[0]?.caption).toBe('Public score');
    expect(posts[0]?.author_name).toBe(author.username);

    await setFollow(viewer.id, author.id, true);
    await expect(fetchFollowCounts(author.id)).resolves.toEqual({ followers: 1, following: 0 });
  });
});
