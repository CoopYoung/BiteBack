import { createClient } from '@supabase/supabase-js';
import { fetchOpsHealth, recordScanPrecheck } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

function anonClient() {
  return createClient(
    process.env.EXPO_PUBLIC_SUPABASE_URL as string,
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function grantRole(user: TestUser, role: 'moderator' | 'admin'): Promise<void> {
  const { error } = await service.from('user_roles').insert({ user_id: user.id, role });
  if (error) throw new Error(error.message);
}

describe('scan photo precheck metrics', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('records anonymous precheck counts a moderator can read, without photo data', async () => {
    const diner = await createTestUser('Austin');
    const moderator = await createTestUser('Dallas');
    created.push(diner, moderator);
    await grantRole(moderator, 'moderator');

    const anon = anonClient();
    expect((await anon.rpc('log_scan_precheck', { p_outcome: 'warn' })).error).not.toBeNull();
    expect((await diner.client.from('ops_metric_events').select('id')).error).not.toBeNull();
    expect((await diner.client.from('scan_precheck_rate').select('id')).error).not.toBeNull();
    expect((await diner.client.rpc('log_scan_precheck', { p_outcome: 'photo' })).error).not.toBeNull();

    await useApiAs(diner);
    await recordScanPrecheck('pass');
    await recordScanPrecheck('warn');
    await recordScanPrecheck('override');
    await recordScanPrecheck('retake');

    await useApiAs(moderator);
    const health = await fetchOpsHealth(1);
    expect(health.precheck_passed).toBeGreaterThanOrEqual(1);
    expect(health.precheck_warned).toBeGreaterThanOrEqual(1);
    expect(health.precheck_overridden).toBeGreaterThanOrEqual(1);
    expect(health.precheck_retaken).toBeGreaterThanOrEqual(1);
    const payload = JSON.stringify(health);
    expect(payload).not.toContain(diner.id);
    expect(payload).not.toContain('receipt.jpg');
  });
});
