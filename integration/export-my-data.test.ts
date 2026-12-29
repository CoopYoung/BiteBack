import { createClient } from '@supabase/supabase-js';
import { exportUserData, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string;

async function saveScoredReceipt(user: TestUser, restaurantName: string): Promise<string> {
  const receiptId = await createDraftReceipt(user.id, 'file:///export.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName,
    subtotal: 12,
    total: 12,
    totalCalories: 900,
    locationCity: 'Austin',
  });
  const { error } = await user.client.from('line_items').insert({
    receipt_id: receiptId,
    item_name: 'Export taco',
    price: 12,
    quantity: 1,
    calories: 900,
  });
  if (error) throw new Error(error.message);
  return receiptId;
}

describe('export_my_data', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns only the caller data, including private profile columns', async () => {
    const owner = await createTestUser('Austin');
    const other = await createTestUser('Dallas');
    created.push(owner, other);

    const { error: bioError } = await owner.client
      .from('users')
      .update({
        bio: 'owner private bio',
        dietary_preferences: { vegan: true, vegetarian: false, keto: false, allergies: ['peanuts'] },
      })
      .eq('id', owner.id);
    expect(bioError).toBeNull();

    const { error: otherBioError } = await other.client
      .from('users')
      .update({ bio: 'other private bio' })
      .eq('id', other.id);
    expect(otherBioError).toBeNull();

    await useApiAs(owner);
    const receiptId = await saveScoredReceipt(owner, 'Export Cafe');
    const { error: reviewError } = await owner.client.from('restaurant_reviews').insert({
      user_id: owner.id,
      restaurant_name: 'Export Cafe',
      restaurant_key: 'export cafe',
      city: 'Austin',
      rating: 5,
      body: 'Great value',
      receipt_id: receiptId,
    });
    expect(reviewError).toBeNull();

    const { error: ratingError } = await owner.client.from('meal_ratings').insert({
      user_id: owner.id,
      receipt_id: receiptId,
      taste: 5,
    });
    expect(ratingError).toBeNull();

    const { error: voteError } = await owner.client.from('item_tag_votes').insert({
      user_id: owner.id,
      item_name: 'export taco',
      restaurant_name: 'export cafe',
      tag: 'fresh',
      vote: 1,
    });
    expect(voteError).toBeNull();

    const { error: followError } = await owner.client.from('user_follows').insert({
      follower_id: owner.id,
      following_id: other.id,
    });
    expect(followError).toBeNull();

    await useApiAs(other);
    await saveScoredReceipt(other, 'Other Cafe');
    const { error: otherReviewError } = await other.client.from('restaurant_reviews').insert({
      user_id: other.id,
      restaurant_name: 'Other Cafe',
      restaurant_key: 'other cafe',
      city: 'Dallas',
      rating: 3,
      body: 'Other diner review',
    });
    expect(otherReviewError).toBeNull();

    await useApiAs(owner);
    const exported = await exportUserData(owner.id);
    expect(exported.user.id).toBe(owner.id);
    expect(exported.user.bio).toBe('owner private bio');
    expect(exported.user.dietary_preferences?.allergies).toEqual(['peanuts']);
    expect(exported.receipts.map((row) => row.restaurant_name)).toEqual(['Export Cafe']);
    expect(exported.line_items.some((row) => row.item_name === 'Export taco')).toBe(true);
    expect(exported.reviews.some((row) => row.body === 'Great value')).toBe(true);
    expect(exported.reviews.some((row) => row.body === 'Other diner review')).toBe(false);
    expect(exported.tag_votes.some((row) => row.tag === 'fresh')).toBe(true);
    expect(exported.receipts[0]).toHaveProperty('score_backed');
    expect(exported.meal_ratings[0]?.score_excluded).toBe(false);
    expect(JSON.stringify(exported)).not.toContain('score_flag_id');
    expect(JSON.stringify(exported)).not.toContain('score_abuse_flags');
    expect(exported.user_follows[0]?.following_id).toBe(other.id);
    expect(exported.user_follows[0]?.following_display_name).toBe(other.username);
    expect(JSON.stringify(exported)).not.toContain('other private bio');
    expect(exported.receipts.some((row) => row.user_id === other.id)).toBe(false);
  });

  it('hides a followed diner display name when that profile is hidden', async () => {
    const owner = await createTestUser('Austin');
    const hidden = await createTestUser('Austin');
    created.push(owner, hidden);

    const { error: followError } = await owner.client.from('user_follows').insert({
      follower_id: owner.id,
      following_id: hidden.id,
    });
    expect(followError).toBeNull();

    const moderator = await createTestUser('Austin');
    created.push(moderator);
    const { error: roleError } = await service.from('user_roles').insert({
      user_id: moderator.id,
      role: 'moderator',
    });
    expect(roleError).toBeNull();
    const { error: hideError } = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'user',
      p_target_id: hidden.id,
    });
    expect(hideError).toBeNull();

    await useApiAs(owner);
    const exported = await exportUserData(owner.id);
    expect(exported.user_follows[0]?.following_id).toBe(hidden.id);
    expect(exported.user_follows[0]?.following_display_name).toBeNull();
  });

  it('omits notifications hidden by a block, matching the inbox', async () => {
    const owner = await createTestUser('Austin');
    const actor = await createTestUser('Austin');
    created.push(owner, actor);

    const { error: followError } = await actor.client.from('user_follows').insert({
      follower_id: actor.id,
      following_id: owner.id,
    });
    expect(followError).toBeNull();

    const { error: blockError } = await owner.client.from('user_blocks').insert({
      blocker_id: owner.id,
      blocked_id: actor.id,
    });
    expect(blockError).toBeNull();

    const { error: noticeError } = await service.from('notifications').insert({
      user_id: owner.id,
      actor_id: null,
      kind: 'moderation',
      body: 'A moderator hid your post.',
    });
    expect(noticeError).toBeNull();

    await useApiAs(owner);
    const exported = await exportUserData(owner.id);
    expect(exported.notifications.some((note) => note.kind === 'follow')).toBe(false);
    expect(exported.notifications.some((note) => note.kind === 'moderation')).toBe(true);
    expect(exported.moderation_notices.some((note) => note.kind === 'moderation')).toBe(true);
  });

  it('rate-limits a fourth export in a day and denies anon', async () => {
    const owner = await createTestUser('Austin');
    created.push(owner);
    await useApiAs(owner);

    await exportUserData(owner.id);
    await exportUserData(owner.id);
    await exportUserData(owner.id);
    await expect(exportUserData(owner.id)).rejects.toThrow(/Too many exports/);

    const { data: events, error: eventError } = await owner.client.from('data_export_events').select('id');
    expect(eventError).not.toBeNull();
    expect(events).toBeNull();

    const anon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: anonError } = await anon.rpc('export_my_data');
    expect(anonError).not.toBeNull();
  });
});
