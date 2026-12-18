import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('diner follows', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets a diner follow someone else and blocks a spoof or a self follow', async () => {
    const diner = await createTestUser('Austin');
    const author = await createTestUser('Chicago');
    created.push(diner, author);
    await useApiAs(diner);

    const { error } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(error).toBeNull();

    const { error: again } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(again).not.toBeNull();

    const { error: selfFollow } = await diner.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: diner.id,
    });
    expect(selfFollow).not.toBeNull();

    const { error: spoof } = await author.client.from('user_follows').insert({
      follower_id: diner.id,
      following_id: author.id,
    });
    expect(spoof).not.toBeNull();

    const { data: visible } = await author.client
      .from('user_follows')
      .select('follower_id, following_id')
      .eq('following_id', author.id);
    expect(visible).toEqual([{ follower_id: diner.id, following_id: author.id }]);

    const { error: strangerDelete } = await author.client
      .from('user_follows')
      .delete()
      .eq('follower_id', diner.id);
    const { data: still } = await diner.client
      .from('user_follows')
      .select('following_id')
      .eq('follower_id', diner.id);
    expect(strangerDelete).toBeNull();
    expect(still).toEqual([{ following_id: author.id }]);

    const { error: removed } = await diner.client
      .from('user_follows')
      .delete()
      .eq('follower_id', diner.id)
      .eq('following_id', author.id);
    expect(removed).toBeNull();
    const { data: after } = await diner.client
      .from('user_follows')
      .select('following_id')
      .eq('follower_id', diner.id);
    expect(after).toEqual([]);
  });
});
