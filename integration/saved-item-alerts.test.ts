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
    expect(exported.saved_item_watch).toEqual([
      expect.objectContaining({
        item_kind: 'dish',
        item_key: 'chicken burrito',
        restaurant_key: 'crowd kitchen',
      }),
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

  it('does not alert when a saved dish first receives a reliable score', async () => {
    const city = `Futureville ${Date.now().toString(36)}`;
    const diner = await createTestUser(city);
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    created.push(diner, ...authors);
    const restaurant = `Future Kitchen ${diner.username}`;
    const item = 'Future Dish';

    await useApiAs(diner);
    await setDishFavorite(
      diner.id,
      { itemName: item, restaurantName: restaurant, city },
      true,
    );
    const seeded = await service
      .from('saved_item_watch')
      .select('last_band, last_price')
      .eq('user_id', diner.id)
      .eq('item_kind', 'dish')
      .maybeSingle();
    expect(seeded.error).toBeNull();
    expect(seeded.data?.last_band ?? null).toBeNull();

    for (const author of authors) {
      await saveMeal(author, restaurant, city, 900, item, 8);
    }

    const { data: dish } = await service
      .from('city_dish_scores')
      .select('city_key, sample_count, confidence, band')
      .eq('restaurant_name', restaurant)
      .eq('item_name', item)
      .maybeSingle();
    expect(dish?.sample_count ?? 0).toBeGreaterThanOrEqual(5);
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [dish!.city_key] })).error).toBeNull();

    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(0);

    const watch = await service
      .from('saved_item_watch')
      .select('last_band')
      .eq('user_id', diner.id)
      .eq('item_kind', 'dish')
      .maybeSingle();
    expect(watch.data?.last_band).toBe(dish!.band);
  });

  it('does not alert when a saved restaurant first becomes reliable', async () => {
    const city = `Earlyville ${Date.now().toString(36)}`;
    const diner = await createTestUser(city);
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    created.push(diner, ...authors);
    const name = `Future Grill ${diner.username}`;

    await useApiAs(diner);
    await setRestaurantFavorite(diner.id, name, true);

    for (const author of authors) {
      await saveMeal(author, name, city, 200);
      const { data: score } = await service
        .from('restaurant_bitter_scores')
        .select('city_key, sample_count, confidence, band')
        .eq('restaurant_name', name)
        .maybeSingle();
      if (score?.city_key) {
        expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score.city_key] })).error).toBeNull();
      }
      await useApiAs(diner);
      expect(await fetchNotifications(diner.id, 30)).toHaveLength(0);
    }

    const { data: ready } = await service
      .from('restaurant_bitter_scores')
      .select('sample_count, confidence, band')
      .eq('restaurant_name', name)
      .single();
    expect(ready!.sample_count).toBeGreaterThanOrEqual(5);
    expect(['med', 'high']).toContain(ready!.confidence);

    const watch = await service
      .from('saved_item_watch')
      .select('last_band')
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant')
      .maybeSingle();
    expect(watch.data?.last_band).toBe(ready!.band);
  });

  it('delivers a band change after the cooldown ends', async () => {
    const city = `Cooldown ${Date.now().toString(36)}`;
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    const diner = await createTestUser(city);
    created.push(...authors, diner);
    const name = `Cooldown Grill ${diner.username}`;

    for (const author of authors) {
      await saveMeal(author, name, city, 1200);
    }
    const { data: score } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key, band')
      .eq('restaurant_name', name)
      .single();

    await useApiAs(diner);
    await setRestaurantFavorite(diner.id, name, true);
    const flipped = score!.band === 'sweet' ? 'bitter' : 'sweet';
    await service
      .from('saved_item_watch')
      .update({ last_band: flipped })
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant');
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(1);

    await service
      .from('saved_item_watch')
      .update({ last_band: flipped })
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant');
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(1);
    const held = await service
      .from('saved_item_watch')
      .select('last_band')
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant')
      .maybeSingle();
    expect(held.data?.last_band).toBe(flipped);

    const aged = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    await service
      .from('saved_item_watch')
      .update({ last_alert_at: aged })
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant');
    await service
      .from('notification_dedupe')
      .update({ last_notified_at: aged })
      .eq('user_id', diner.id)
      .eq('kind', 'bitter_trend');
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    expect(await fetchNotifications(diner.id, 30)).toHaveLength(2);
  });

  it('delivers a band change after the daily cap clears', async () => {
    const city = `Capville ${Date.now().toString(36)}`;
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    const diner = await createTestUser(city);
    created.push(...authors, diner);
    const name = `Cap Grill ${diner.username}`;

    for (const author of authors) {
      await saveMeal(author, name, city, 1200);
    }
    const { data: score } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key, band')
      .eq('restaurant_name', name)
      .single();

    await useApiAs(diner);
    await setRestaurantFavorite(diner.id, name, true);
    const fillers = await service.from('notifications').insert(
      Array.from({ length: 8 }, (_, index) => ({
        user_id: diner.id,
        actor_id: null,
        kind: 'bitter_trend',
        restaurant_name: `Filler ${index}`,
        city,
        body: `Filler ${index} moved`,
      })),
    );
    expect(fillers.error).toBeNull();

    const flipped = score!.band === 'sweet' ? 'bitter' : 'sweet';
    await service
      .from('saved_item_watch')
      .update({ last_band: flipped })
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant');
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    const duringCap = await fetchNotifications(diner.id, 30);
    expect(duringCap.filter((note) => note.restaurant_name === name)).toHaveLength(0);
    const held = await service
      .from('saved_item_watch')
      .select('last_band')
      .eq('user_id', diner.id)
      .eq('item_kind', 'restaurant')
      .maybeSingle();
    expect(held.data?.last_band).toBe(flipped);

    await service.from('notifications').delete().eq('user_id', diner.id).like('restaurant_name', 'Filler %');
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();
    await useApiAs(diner);
    const delivered = await fetchNotifications(diner.id, 30);
    expect(delivered.filter((note) => note.restaurant_name === name).map((note) => note.kind)).toEqual([
      'bitter_trend',
    ]);
  });

  it('keeps restaurant typical price on the per-diner receipt cap', async () => {
    const city = `Capprice ${Date.now().toString(36)}`;
    const authors = await Promise.all([0, 1, 2, 3, 4].map(() => createTestUser(city)));
    const diner = await createTestUser(city);
    const spammer = await createTestUser(city);
    created.push(...authors, diner, spammer);
    const name = `Median Grill ${diner.username}`;

    for (const author of authors) {
      await saveMeal(author, name, city, 900, undefined, 10);
    }
    const { data: score } = await service
      .from('restaurant_bitter_scores')
      .select('restaurant_key, city_key')
      .eq('restaurant_name', name)
      .single();

    await useApiAs(diner);
    await setRestaurantFavorite(diner.id, name, true);

    for (let i = 0; i < 6; i += 1) {
      await saveMeal(spammer, name, city, 900, undefined, 40);
    }
    expect((await service.rpc('refresh_bitter_scores', { p_city_keys: [score!.city_key] })).error).toBeNull();

    const median = await service.rpc('restaurant_typical_price', {
      p_restaurant_key: score!.restaurant_key,
      p_city_key: score!.city_key,
    });
    expect(median.error).toBeNull();
    expect(Number(median.data)).toBe(10);

    await useApiAs(diner);
    const notes = await fetchNotifications(diner.id, 30);
    expect(notes.some((note) => note.kind === 'saved_price_change')).toBe(false);
  });
});
