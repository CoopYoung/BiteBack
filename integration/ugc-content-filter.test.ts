import { createTestUser, removeUser, type TestUser } from './helpers';

describe('UGC content filter', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects an objectionable post caption and still accepts ordinary text', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const blocked = await diner.client.from('posts').insert({
      user_id: diner.id,
      caption: 'kill yourself',
    });
    expect(blocked.error?.message ?? '').toMatch(/not allowed/i);

    const allowed = await diner.client
      .from('posts')
      .insert({
        user_id: diner.id,
        caption: 'Worth the wait',
      })
      .select('id, caption')
      .single();
    expect(allowed.error).toBeNull();
    expect(allowed.data?.caption).toBe('Worth the wait');
  });
});
