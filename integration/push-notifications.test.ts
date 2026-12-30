import { drainPushQueue } from '@/lib/pushLogic/drainPushQueue';
import {
  fetchNotificationPreferences,
  setPushPreferences,
  unregisterPushToken,
} from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

async function insertNote(userId: string, kind: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await service
    .from('notifications')
    .insert({
      user_id: userId,
      actor_id: extra.actor_id ?? null,
      kind,
      restaurant_name: extra.restaurant_name ?? null,
      city: extra.city ?? null,
      item_name: extra.item_name ?? null,
      body: extra.body ?? null,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

describe('push notifications', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('registers an owner-only token and includes it in export', async () => {
    const diner = await createTestUser('Austin');
    const other = await createTestUser('Austin');
    created.push(diner, other);

    await useApiAs(diner);
    const { error } = await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[owner-token-1]',
      p_platform: 'ios',
    });
    expect(error).toBeNull();

    const { data: own } = await diner.client.from('push_tokens').select('token, platform, enabled');
    expect(own).toEqual([
      expect.objectContaining({ token: 'ExponentPushToken[owner-token-1]', platform: 'ios', enabled: true }),
    ]);

    const { data: leaked } = await other.client.from('push_tokens').select('token');
    expect(leaked ?? []).toEqual([]);

    const { data: exported, error: exportError } = await diner.client.rpc('export_my_data');
    expect(exportError).toBeNull();
    expect(exported.push_tokens).toEqual(
      expect.arrayContaining([expect.objectContaining({ token: 'ExponentPushToken[owner-token-1]' })]),
    );
    expect(exported.notification_preferences.push_saved_changes).toBe(true);
    expect(exported.notification_preferences.push_likes).toBe(false);
  });

  it('enqueues opted-in kinds once and skips low-value defaults', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[queue-token-22]',
      p_platform: 'android',
    });

    const goId = await insertNote(diner.id, 'go_verdict', { restaurant_name: 'Taco Stand', city: 'Austin' });
    const likeId = await insertNote(diner.id, 'like');
    const { data: jobs } = await service
      .from('notification_push_queue')
      .select('notification_id, status')
      .eq('user_id', diner.id);
    expect(jobs?.map((row) => row.notification_id)).toEqual([goId]);
    expect(jobs?.[0]?.status).toBe('pending');

    await service.from('notification_push_queue').insert({
      notification_id: goId,
      user_id: diner.id,
    });
    const { data: again } = await service
      .from('notification_push_queue')
      .select('id')
      .eq('notification_id', goId);
    expect(again).toHaveLength(1);
    expect(likeId).toBeTruthy();
  });

  it('honors push preference toggles', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);
    await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[pref-token-333]',
      p_platform: 'ios',
    });
    await setPushPreferences(diner.id, {
      push_likes: true,
      push_comments: false,
      push_follows: false,
      push_go_verdicts: false,
      push_bitter_trends: false,
      push_budget_reminders: false,
      push_saved_changes: false,
      quiet_hours_enabled: false,
    });
    const prefs = await fetchNotificationPreferences(diner.id);
    expect(prefs.push_likes).toBe(true);
    expect(prefs.push_go_verdicts).toBe(false);

    const likeId = await insertNote(diner.id, 'like');
    await insertNote(diner.id, 'go_verdict', { restaurant_name: 'Taco Stand', city: 'Austin' });
    const { data: jobs } = await service
      .from('notification_push_queue')
      .select('notification_id')
      .eq('user_id', diner.id);
    expect(jobs?.map((row) => row.notification_id)).toEqual([likeId]);
  });

  it('delays a push during quiet hours in the diner time zone', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await service.from('users').update({ time_zone: 'Pacific/Honolulu' }).eq('id', diner.id);
    await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[quiet-token-44]',
      p_platform: 'ios',
    });
    await service.from('notification_preferences').upsert({
      user_id: diner.id,
      quiet_hours_enabled: true,
      quiet_hours_start: '00:00',
      quiet_hours_end: '23:59',
      push_go_verdicts: true,
    });

    await insertNote(diner.id, 'go_verdict', { restaurant_name: 'Taco Stand', city: 'Austin' });
    const { data: job } = await service
      .from('notification_push_queue')
      .select('next_attempt_at, status')
      .eq('user_id', diner.id)
      .single();
    expect(job?.status).toBe('pending');
    expect(new Date(job?.next_attempt_at ?? 0).getTime()).toBeGreaterThan(Date.now() + 30_000);
  });

  it('drains with a mocked Expo API and disables DeviceNotRegistered tokens', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[drain-token-55]',
      p_platform: 'ios',
    });
    await service.from('notification_preferences').upsert({
      user_id: diner.id,
      quiet_hours_enabled: false,
      push_go_verdicts: true,
    });
    await insertNote(diner.id, 'go_verdict', {
      restaurant_name: 'Taco Stand',
      city: 'Austin',
      body: null,
    });

    const fetchImpl = jest.fn(async (url: string) => {
      if (String(url).includes('getReceipts')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { 'ticket-drain': { status: 'error', details: { error: 'DeviceNotRegistered' } } },
          }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ status: 'ok', id: 'ticket-drain' }] }),
      } as Response;
    });

    const result = await drainPushQueue({
      client: {
        rpc: async (fn, args) => {
          const response = await service.rpc(fn, args ?? {});
          return { data: response.data, error: response.error };
        },
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(result.sent).toBe(1);
    expect(result.disabledTokens).toBe(1);

    const { data: token } = await service
      .from('push_tokens')
      .select('enabled')
      .eq('token', 'ExponentPushToken[drain-token-55]')
      .single();
    expect(token?.enabled).toBe(false);

    const second = await drainPushQueue({
      client: {
        rpc: async (fn, args) => {
          const response = await service.rpc(fn, args ?? {});
          return { data: response.data, error: response.error };
        },
      },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(second.claimed).toBe(0);
  });

  it('removes tokens on unregister and account delete', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);
    await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[cleanup-token-6]',
      p_platform: 'android',
    });
    await unregisterPushToken();
    const { data: afterSignOut } = await service.from('push_tokens').select('id').eq('user_id', diner.id);
    expect(afterSignOut ?? []).toEqual([]);

    await diner.client.rpc('register_push_token', {
      p_token: 'ExponentPushToken[cleanup-token-7]',
      p_platform: 'android',
    });
    const { error } = await diner.client.rpc('delete_own_account');
    expect(error).toBeNull();
    const { data: afterDelete } = await service
      .from('push_tokens')
      .select('id')
      .eq('token', 'ExponentPushToken[cleanup-token-7]');
    expect(afterDelete ?? []).toEqual([]);
    created.pop();
  });

  it('denies anon token registration and queue reads', async () => {
    const { createClient } = await import('@supabase/supabase-js');
    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { error } = await anon.rpc('register_push_token', {
      p_token: 'ExponentPushToken[anon-token-88]',
      p_platform: 'ios',
    });
    expect(error).toBeTruthy();
    const { error: queueError } = await anon.from('notification_push_queue').select('id');
    expect(queueError).toBeTruthy();
    const { error: claimError } = await anon.rpc('claim_push_jobs', { p_limit: 1 });
    expect(claimError).toBeTruthy();
  });
});
