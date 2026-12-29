import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, service, signOutApi, type TestUser } from './helpers';

describe('premium flag', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('ignores a diner granting themselves premium', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error } = await diner.client.from('users').update({ is_premium: true }).eq('id', diner.id);
    expect(error).not.toBeNull();

    const { data: afterSelf } = await service
      .from('users')
      .select('is_premium')
      .eq('id', diner.id)
      .single();
    expect(afterSelf?.is_premium).toBe(false);

    const { error: nameError } = await diner.client
      .from('users')
      .update({ display_name: 'Ada' })
      .eq('id', diner.id);
    expect(nameError).toBeNull();

    const { error: grantError } = await service
      .from('users')
      .update({ is_premium: true })
      .eq('id', diner.id);
    expect(grantError).toBeNull();

    const { data: granted } = await service
      .from('users')
      .select('is_premium, display_name')
      .eq('id', diner.id)
      .single();
    expect(granted?.is_premium).toBe(true);
    expect(granted?.display_name).toBe('Ada');
  });

  it('stores a new profile as free even when the insert asks for premium', async () => {
    const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
    const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string;
    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const username = `p${Date.now().toString(36)}`;
    const { data, error } = await client.auth.signUp({
      email: `${username}@biteback.test`,
      password: 'password123',
    });
    expect(error).toBeNull();
    const id = data.user?.id as string;
    created.push({
      id,
      email: `${username}@biteback.test`,
      password: 'password123',
      username,
      client,
    });

    const { error: insertError } = await client.from('users').insert({
      id,
      username,
      display_name: username,
      is_premium: true,
    });
    expect(insertError).not.toBeNull();
    const { error: retryError } = await client.from('users').insert({
      id,
      username,
      display_name: username,
    });
    const duplicate = (retryError as { code?: string } | null)?.code === '23505';
    expect(retryError == null || duplicate).toBe(true);

    const { data: stored } = await service.from('users').select('is_premium').eq('id', id).single();
    expect(stored?.is_premium).toBe(false);
  });
});
