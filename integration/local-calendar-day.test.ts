import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';
import { fetchOwnProfile } from '@/lib/api';

describe('users.time_zone', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the owner store a valid zone and hides it from another diner', async () => {
    const owner = await createTestUser('Chicago');
    const viewer = await createTestUser('Austin');
    created.push(owner, viewer);

    const { error: saveError } = await owner.client
      .from('users')
      .update({ time_zone: 'America/Chicago' })
      .eq('id', owner.id);
    expect(saveError).toBeNull();

    await useApiAs(owner);
    const own = await fetchOwnProfile();
    expect(own?.time_zone).toBe('America/Chicago');

    const { data: leaked, error: leakError } = await viewer.client
      .from('users')
      .select('time_zone')
      .eq('id', owner.id);
    expect(leakError).not.toBeNull();
    expect(leaked).toBeNull();

    const { data: ownSelect, error: ownSelectError } = await owner.client
      .from('users')
      .select('time_zone')
      .eq('id', owner.id);
    expect(ownSelectError).not.toBeNull();
    expect(ownSelect).toBeNull();
  });

  it('rejects an invalid time zone', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error } = await diner.client
      .from('users')
      .update({ time_zone: 'Not/AZone' })
      .eq('id', diner.id);
    expect(error).not.toBeNull();
    expect(error?.message ?? '').toMatch(/invalid time zone/i);

    await useApiAs(diner);
    const own = await fetchOwnProfile();
    expect(own?.time_zone ?? null).toBeNull();
  });
});
