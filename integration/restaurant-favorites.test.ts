import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('restaurant favorites', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('saves one normalized restaurant and hides it from other diners', async () => {
    const diner = await createTestUser('Austin');
    const stranger = await createTestUser('Chicago');
    created.push(diner, stranger);
    await useApiAs(diner);

    const { error } = await diner.client.from('restaurant_favorites').insert({
      user_id: diner.id,
      restaurant_name: 'Taco  Bell',
      restaurant_key: 'wrong',
    });
    expect(error).toBeNull();

    const { error: again } = await diner.client.from('restaurant_favorites').insert({
      user_id: diner.id,
      restaurant_name: 'taco bell',
      restaurant_key: 'taco bell',
    });
    expect(again).not.toBeNull();

    const { data: mine } = await diner.client
      .from('restaurant_favorites')
      .select('restaurant_key, restaurant_name')
      .eq('user_id', diner.id);
    expect(mine).toEqual([{ restaurant_key: 'taco bell', restaurant_name: 'Taco Bell' }]);

    const { error: spoof } = await stranger.client.from('restaurant_favorites').insert({
      user_id: diner.id,
      restaurant_name: 'Secret',
      restaurant_key: 'secret',
    });
    expect(spoof).not.toBeNull();

    const { data: hidden } = await stranger.client.from('restaurant_favorites').select('restaurant_key');
    expect(hidden).toEqual([]);

    const { error: blank } = await diner.client.from('restaurant_favorites').insert({
      user_id: diner.id,
      restaurant_name: '   ',
      restaurant_key: 'blank',
    });
    expect(blank).not.toBeNull();
  });
});
