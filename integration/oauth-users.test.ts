import { deleteOwnAccount, fetchOwnProfile } from '@/lib/api';
import { createClient } from '@supabase/supabase-js';
import { removeUser, service, signOutApi, useApiAs, type TestUser } from './helpers';

describe('OAuth-created users', () => {
  const created: string[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((id) => removeUser(id)));
  });

  it('creates a users row for a provider signup and lets that diner delete the account', async () => {
    const username = `oauth${Date.now().toString(36)}`;
    const email = `${username}@biteback.test`;
    const password = 'password123';
    const { data, error } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { provider: 'google', providers: ['google'] },
      user_metadata: { full_name: 'OAuth Ada', name: 'OAuth Ada' },
    });
    if (error || !data.user) {
      throw new Error(`admin create failed: ${error?.message ?? 'no user'}`);
    }
    created.push(data.user.id);

    const { data: profile, error: profileError } = await service
      .from('users')
      .select('id, username, display_name, time_zone, onboarded_at')
      .eq('id', data.user.id)
      .single();
    expect(profileError).toBeNull();
    expect(profile?.username).toBe(username);
    expect(profile?.display_name).toBe('OAuth Ada');
    expect(profile?.onboarded_at).toBeNull();

    const client = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const signedIn = await client.auth.signInWithPassword({ email, password });
    expect(signedIn.error).toBeNull();

    const sessionUser: TestUser = {
      id: data.user.id,
      email,
      password,
      username,
      client,
    };
    await useApiAs(sessionUser);
    const own = await fetchOwnProfile();
    expect(own?.id).toBe(data.user.id);
    expect(own?.display_name).toBe('OAuth Ada');

    const { error: zoneError } = await client
      .from('users')
      .update({ time_zone: 'America/Chicago' })
      .eq('id', data.user.id);
    expect(zoneError).toBeNull();

    await deleteOwnAccount();
    const { data: gone } = await service.from('users').select('id').eq('id', data.user.id);
    expect(gone).toEqual([]);
    created.pop();
  });

  it('does not let a diner read apple_refresh_tokens', async () => {
    const username = `tok${Date.now().toString(36)}`;
    const email = `${username}@biteback.test`;
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: 'password123',
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new Error(`admin create failed: ${error?.message ?? 'no user'}`);
    }
    created.push(data.user.id);

    const client = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    await client.auth.signInWithPassword({ email, password: 'password123' });
    const denied = await client.from('apple_refresh_tokens').select('user_id');
    expect(denied.error).not.toBeNull();
  });
});
