import { createClient } from '@supabase/supabase-js';
import { reportAppError } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

function anonClient() {
  return createClient(required('EXPO_PUBLIC_SUPABASE_URL'), required('EXPO_PUBLIC_SUPABASE_ANON_KEY'), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

describe('app_errors', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
    await service.from('app_errors').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await service.from('app_error_events').delete().neq('id', '00000000-0000-0000-0000-000000000000');
  });

  it('lets a signed-in diner insert and denies client reads', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    await reportAppError({
      message: 'home exploded',
      stack: 'Error: home exploded',
      screen: 'home',
    });

    const { data: stored, error: storedError } = await service
      .from('app_errors')
      .select('user_id, message, screen, platform, app_version')
      .eq('user_id', diner.id)
      .eq('message', 'home exploded')
      .maybeSingle();
    expect(storedError).toBeNull();
    expect(stored?.user_id).toBe(diner.id);
    expect(stored?.screen).toBe('home');
    expect(stored?.app_version).toBeTruthy();

    const hidden = await diner.client.from('app_errors').select('id');
    expect(hidden.error).not.toBeNull();
    expect(hidden.data).toBeNull();
  });

  it('truncates a long message and stack', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error } = await diner.client.from('app_errors').insert({
      message: 'm'.repeat(600),
      stack: 's'.repeat(5000),
      screen: 'scan',
    });
    expect(error).toBeNull();

    const { data } = await service
      .from('app_errors')
      .select('message, stack')
      .eq('user_id', diner.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .single();
    expect(data?.message).toHaveLength(500);
    expect(data?.stack).toHaveLength(4000);
  });

  it('lets anon insert without spoofing user_id', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const anon = anonClient();

    const { error } = await anon.from('app_errors').insert({
      user_id: diner.id,
      message: 'anon crash',
      screen: 'login',
    });
    expect(error).toBeNull();

    const { data } = await service
      .from('app_errors')
      .select('user_id, message')
      .eq('message', 'anon crash')
      .maybeSingle();
    expect(data?.user_id).toBeNull();

    const hidden = await anon.from('app_errors').select('id');
    expect(hidden.error).not.toBeNull();
  });

  it('rate limits a signed-in diner and anon separately', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    for (let index = 0; index < 20; index += 1) {
      const { error } = await diner.client.from('app_errors').insert({
        message: `user report ${index}`,
      });
      expect(error).toBeNull();
    }
    const { error: blocked } = await diner.client.from('app_errors').insert({
      message: 'one too many',
    });
    expect(blocked?.message).toMatch(/Too many error reports/);

    const anon = anonClient();
    const { error: anonOk } = await anon.from('app_errors').insert({
      message: 'anon still allowed',
    });
    expect(anonOk).toBeNull();
  });

  it('lets only the service role clean up rows older than 30 days', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error: insertError } = await service.from('app_errors').insert({
      user_id: diner.id,
      message: 'stale crash',
      created_at: '2020-01-01T00:00:00.000Z',
    });
    expect(insertError).toBeNull();

    const denied = await diner.client.rpc('cleanup_app_errors');
    expect(denied.error).not.toBeNull();

    const cleaned = await service.rpc('cleanup_app_errors');
    expect(cleaned.error).toBeNull();

    const { data } = await service.from('app_errors').select('id').eq('message', 'stale crash');
    expect(data ?? []).toHaveLength(0);
  });
});
