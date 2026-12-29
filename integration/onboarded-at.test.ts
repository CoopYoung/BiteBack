import { createClient } from '@supabase/supabase-js';
import { fetchOwnProfile, markOnboarded } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('onboarded_at privacy', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the owner stamp and read onboarded_at and hides it from another diner', async () => {
    const owner = await createTestUser('Austin');
    const viewer = await createTestUser('Chicago');
    created.push(owner, viewer);

    await useApiAs(owner);
    const before = await fetchOwnProfile();
    expect(before?.id).toBe(owner.id);
    expect(before?.onboarded_at ?? null).toBeNull();

    const stamped = await markOnboarded();
    expect(stamped).toBeTruthy();
    const own = await fetchOwnProfile();
    expect(own?.onboarded_at).toBe(stamped);

    const again = await markOnboarded();
    expect(again).toBe(stamped);

    const { data: leaked, error: leakError } = await viewer.client
      .from('users')
      .select('onboarded_at')
      .eq('id', owner.id);
    expect(leakError).not.toBeNull();
    expect(leaked).toBeNull();

    const { error: writeError } = await owner.client
      .from('users')
      .update({ onboarded_at: null })
      .eq('id', owner.id);
    expect(writeError).not.toBeNull();

    const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
    const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string;
    const anon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: anonError } = await anon.rpc('mark_onboarded');
    expect(anonError).not.toBeNull();

    await useApiAs(owner);
    const still = await fetchOwnProfile();
    expect(still?.onboarded_at).toBe(stamped);
  });
});
