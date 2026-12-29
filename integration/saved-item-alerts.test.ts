import { createDraftReceipt } from '@/lib/services/receipt';
import {
  exportUserData,
  fetchDishFavorites,
  fetchNotifications,
  saveReceipt,
  setDishFavorite,
  setNotificationPreferences,
  setRestaurantFavorite,
} from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

async function saveMeal(
  user: TestUser,
  restaurant: string,
  city: string,
  calories: number,
  item?: string,
  price = 10,
): Promise<void> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: price,
    total: price,
    totalCalories: calories,
    locationCity: city,
  });
  if (item) {
    const { error } = await user.client.from('line_items').insert({
      receipt_id: receiptId,
      item_name: item,
      price,
      quantity: 1,
      calories,
    });
    if (error) throw new Error(error.message);
  }
}

describe('saved item alerts', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('keeps dish favorites private and includes them in export', async () => {
    const diner = await createTestUser('Austin');
    const stranger = await createTestUser('Austin');
    created.push(diner, stranger);

    await useApiAs(diner);
    await setDishFavorite(
      diner.id,
      { itemName: 'Chicken Burrito', restaurantName: 'Crowd Kitchen', city: 'Austin' },
      true,
    );
    const mine = await fetchDishFavorites(diner.id);
    expect(mine).toEqual([
      expect.objectContaining({
        item_key: 'chicken burrito',
        restaurant_key: 'crowd kitchen',
        city_key: 'austin',
      }),
    ]);

    const exported = await exportUserData(diner.id);
    expect(exported.dish_favorites).toEqual([
      expect.objectContaining({ item_name: 'Chicken Burrito' }),
    ]);
    expect(exported.notification_preferences.saved_changes).toBe(true);

    const hidden = await stranger.client.from('dish_favorites').select('item_key');
    expect(hidden.data ?? []).toEqual([]);
    const spoof = await stranger.client.from('dish_favorites').insert({
      user_id: diner.id,
      item_name: 'Taco',
      restaurant_name: 'Crowd Kitchen',
      city: 'Austin',
      item_key: 'taco',
      restaurant_key: 'crowd kitchen',
      city_key: 'austin',
    });
    expect(spoof.error).not.toBeNull();
  });

  it('alerts a saved restaurant after a gated band change and stays idempotent', async () => {
    const city = `Alertown ${Date.now().toString(36)}`;
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    const diner = await createTestUser(city);
    const muted = await createTestUser(city);
    created.push(...authors, diner, muted);
    const name = `Alert Grill ${diner.username}`;

    for (const author of authors) {
      await saveMeal(author, name, city, 1200);
    }

    const { data: score, error: scoreError } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key, band, sample_count, confidence')
      .eq('restaurant_name', name)
      .single();
    expect(scoreError).toBeNull();
    expect(score!.sample_count).toBeGreaterThanOrEqual(5);

    await useApiAs(diner);
    await setRestaurantFavorite(diner.id, name, true);
    await useApiAs(muted);
    await setNotificationPreferences(muted.id, {
      likes: true,
      comments: true,
      follows: true,
      go_verdicts: true,
      bitter_trends: true,
      budget_reminders: true,
      saved_changes: false,
    });
    await setRestaurantFavorite(muted.id, name, true);

    const flipped = score!.band === 'sweet' ? 'bitter' : 'sweet';
    const watch = await service
      .from('saved_item_watch')
      .update({ last_band: flipped })
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant');
    expect(watch.error).toBeNull();
    await service
      .from('saved_item_watch')
      .update({ last_band: flipped })
      .eq('user_id', muted.id)
      .eq('item_kind', 'restaurant');

    const refreshed = await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] });
    expect(refreshed.error).toBeNull();

    await useApiAs(diner);
    const notes = await fetchNotifications(diner.id, 30);
    expect(notes.map((note) => note.kind)).toEqual(['bitter_trend']);
    expect(notes[0]?.restaurant_name).toBe(name);
    expect(notes[0]?.body ?? '').toMatch(/moved to /);
    expect(notes[0]?.receipt_id ?? null).toBeNull();
    expect(notes[0]?.actor_id ?? null).toBeNull();

    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(1);

    await useApiAs(muted);
    expect(await fetchNotifications(muted.id, 30)).toHaveLength(0);
  });

  it('does not alert from a single diner or a sparse sample', async () => {
    const city = `Sparse ${Date.now().toString(36)}`;
    const author = await createTestUser(city);
    const diner = await createTestUser(city);
    created.push(author, diner);
    const name = `Solo Grill ${diner.username}`;
    await saveMeal(author, name, city, 1200);

    await useApiAs(diner);
    await setRestaurantFavorite(diner.id, name, true);
    await service
      .from('saved_item_watch')
      .update({ last_band: 'bitter' })
      .eq('user_id', diner.id);

    const { data: score } = await service
      .from('restaurant_bitter_scores')
      .select('city_key')
      .eq('restaurant_name', name)
      .single();
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(0);
  });

  it('alerts a saved dish when the typical price moves enough', async () => {
    const city = `Priceville ${Date.now().toString(36)}`;
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    const diner = await createTestUser(city);
    created.push(...authors, diner);
    const restaurant = `Price Kitchen ${diner.username}`;
    const item = 'Alert burrito';

    for (const author of authors) {
      await saveMeal(author, restaurant, city, 900, item, 8);
    }

    await useApiAs(diner);
    await setDishFavorite(
      diner.id,
      { itemName: item, restaurantName: restaurant, city },
      true,
    );
    const watch = await service
      .from('saved_item_watch')
      .update({ last_price: 4 })
      .eq('user_id', diner.id)
      .eq('item_kind', 'dish');
    expect(watch.error).toBeNull();

    const { data: dish } = await service
      .from('city_dish_scores')
      .select('city_key, typical_price, sample_count')
      .eq('restaurant_name', restaurant)
      .eq('item_name', item)
      .maybeSingle();
    expect(dish?.sample_count ?? 0).toBeGreaterThanOrEqual(5);

    expect((await service.rpc('generate_saved_item_alerts', { p_city_keys: [dish!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    const notes = await fetchNotifications(diner.id, 30);
    expect(notes.some((note) => note.kind === 'saved_price_change')).toBe(true);
    expect(notes.find((note) => note.kind === 'saved_price_change')?.item_name?.toLowerCase()).toContain('burrito');
  });
});
