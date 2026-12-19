import { createTestUser, removeUser, service, signOutApi, type TestUser } from './helpers';

describe('write rate limits', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects the eleventh post in an hour and still allows another diner', async () => {
    const diner = await createTestUser('Austin');
    const other = await createTestUser('Chicago');
    created.push(diner, other);

    for (let index = 0; index < 10; index += 1) {
      const { error } = await diner.client.from('posts').insert({
        user_id: diner.id,
        caption: `Post ${index}`,
      });
      expect(error).toBeNull();
    }

    const { data: first } = await diner.client
      .from('posts')
      .select('id')
      .eq('user_id', diner.id)
      .limit(1)
      .single();
    const { error: removed } = await diner.client.from('posts').delete().eq('id', first?.id as string);
    expect(removed).toBeNull();

    const { error: blocked } = await diner.client.from('posts').insert({
      user_id: diner.id,
      caption: 'One too many',
    });
    expect(blocked?.message).toMatch(/Too many writes/);

    const hidden = await diner.client.from('write_events').select('id');
    expect(hidden.error).not.toBeNull();

    const { count: recorded } = await service
      .from('write_events')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', diner.id)
      .eq('kind', 'post');
    expect(recorded).toBe(10);

    const { count } = await diner.client
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', diner.id);
    expect(count).toBe(9);

    const { error: otherPost } = await other.client.from('posts').insert({
      user_id: other.id,
      caption: 'Other diner',
    });
    expect(otherPost).toBeNull();
  });
});
