import { createClient } from '@supabase/supabase-js';
import { fetchOpsHealth } from '@/lib/api';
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

describe('ops health', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('denies anon, a diner, and a client read of job or refund tables', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const anon = anonClient();
    const anonCall = await anon.rpc('get_ops_health', { p_days: 7 });
    expect(anonCall.error).not.toBeNull();

    const dinerCall = await diner.client.rpc('get_ops_health', { p_days: 7 });
    expect(dinerCall.error).not.toBeNull();

    const jobs = await diner.client.from('ops_job_runs').select('job_name');
    expect(jobs.error).not.toBeNull();
    const refunds = await diner.client.from('receipt_scan_refunds').select('id');
    expect(refunds.error).not.toBeNull();
  });

  it('returns aggregate counts to a moderator and an admin without private fields', async () => {
    const moderator = await createTestUser('Austin');
    const admin = await createTestUser('Dallas');
    const diner = await createTestUser('Chicago');
    created.push(moderator, admin, diner);
    await grantRole(moderator, 'moderator');
    await grantRole(admin, 'admin');

    const inserted = await service.from('app_errors').insert({
      user_id: diner.id,
      message: `Crash for ${diner.email} id 11111111-1111-4111-8111-111111111111`,
      stack: 'secret stack with token',
    });
    expect(inserted.error).toBeNull();

    const scan = await service.from('receipt_scan_events').insert({ user_id: diner.id });
    expect(scan.error).toBeNull();
    const cache = await service.from('receipt_scan_cache').insert({
      user_id: diner.id,
      image_hash: 'abcd1234',
      result: { restaurantName: 'Hidden Grill' },
    });
    expect(cache.error).toBeNull();

    const cleaned = await service.rpc('cleanup_app_errors');
    expect(cleaned.error).toBeNull();
    const notices = await service.rpc('cleanup_read_notifications');
    expect(notices.error).toBeNull();

    await useApiAs(moderator);
    const health = await fetchOpsHealth(7);
    expect(health.days).toBe(7);
    expect(health.errors_by_day.length).toBeGreaterThan(0);
    expect(health.global_scan_cap).toBeGreaterThan(0);
    expect(health.last_cleanup_app_errors).toBeTruthy();
    expect(health.last_cleanup_read_notifications).toBeTruthy();
    const payload = JSON.stringify(health);
    expect(payload).not.toContain(diner.id);
    expect(payload).not.toContain(diner.email);
    expect(payload).not.toContain('secret stack');
    expect(payload).not.toContain('Hidden Grill');
    expect(health.top_errors.some((row) => row.message.includes('[redacted]'))).toBe(true);

    const adminCall = await admin.client.rpc('get_ops_health', { p_days: 1 });
    expect(adminCall.error).toBeNull();
    expect((adminCall.data as { days?: number } | null)?.days).toBe(1);

    const refunded = await service.rpc('refund_receipt_scan', { p_user_id: diner.id });
    expect(refunded.error).toBeNull();
    const afterRefund = await moderator.client.rpc('get_ops_health', { p_days: 1 });
    expect(afterRefund.error).toBeNull();
    const scans = ((afterRefund.data as { scans_by_day?: Array<{ refunded_scans: number }> })
      ?.scans_by_day ?? []);
    expect(scans.some((row) => row.refunded_scans >= 1)).toBe(true);
  });
});
