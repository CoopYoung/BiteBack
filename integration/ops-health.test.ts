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

    await service.rpc('refresh_bitter_scores_full');
    await useApiAs(moderator);
    const health = await fetchOpsHealth(7);
    expect(health.days).toBe(7);
    expect(health.errors_by_day.length).toBeGreaterThan(0);
    expect(health.global_scan_cap).toBeGreaterThan(0);
    expect(health.last_cleanup_app_errors).toBeTruthy();
    expect(health.last_cleanup_read_notifications).toBeTruthy();
    expect(health.last_refresh_bitter_scores).toBeTruthy();
    expect(health.score_refresh_stale).toBe(false);
    expect(health.precheck_passed).toBeGreaterThanOrEqual(0);
    expect(health.precheck_warned).toBeGreaterThanOrEqual(0);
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

describe('ops health review fixes', () => {
  const created: TestUser[] = [];
  const errorMessages: string[] = [];

  type Health = {
    days: number;
    errors_by_day: Array<{ day: string; count: number }>;
    top_errors: Array<{ message: string; count: number }>;
    scans_by_day: Array<{
      day: string;
      fresh_scans: number;
      cached_scans: number;
      refunded_scans: number;
      users_at_limit: number;
    }>;
    exports_by_day: Array<{ day: string; count: number }>;
  };

  async function user(role?: 'moderator' | 'admin'): Promise<TestUser> {
    const made = await createTestUser('Austin');
    created.push(made);
    if (role) await grantRole(made, role);
    return made;
  }

  async function health(viewer: TestUser, days: number | null = 7): Promise<Health> {
    const { data, error } = await viewer.client.rpc('get_ops_health', { p_days: days });
    if (error) throw new Error(error.message);
    return data as Health;
  }

  function total(data: Health, key: 'fresh_scans' | 'cached_scans' | 'refunded_scans'): number {
    return data.scans_by_day.reduce((sum, row) => sum + row[key], 0);
  }

  afterEach(async () => {
    await signOutApi();
    if (errorMessages.length > 0) {
      await service.from('app_errors').delete().in('message', errorMessages.splice(0));
    }
    await Promise.all(created.splice(0).map((item) => removeUser(item.id)));
  });

  it('prevents diners and moderators from granting themselves admin', async () => {
    const diner = await user();
    const moderator = await user('moderator');
    const anon = anonClient();

    expect((await diner.client.rpc('is_moderator')).data).toBe(false);
    expect(
      (await diner.client.from('user_roles').insert({ user_id: diner.id, role: 'admin' })).error
        ?.code,
    ).toBe('42501');
    expect(
      (
        await moderator.client
          .from('user_roles')
          .update({ role: 'admin' })
          .eq('user_id', moderator.id)
      ).error?.code,
    ).toBe('42501');
    await diner.client.auth.updateUser({ data: { role: 'admin', is_moderator: true } });

    const denied = await diner.client.rpc('get_ops_health', { p_days: 7 });
    expect(denied.error?.code).toBe('42501');
    expect(denied.data).toBeNull();

    for (const client of [diner.client, moderator.client, anon]) {
      expect((await client.rpc('record_receipt_scan_cache_hit')).error).not.toBeNull();
      expect((await client.from('ops_metric_events').select('id')).error).not.toBeNull();
      expect(
        (await client.from('ops_metric_events').insert({ kind: 'cached_scan' })).error,
      ).not.toBeNull();
    }

    const roles = await service
      .from('user_roles')
      .select('user_id, role')
      .in('user_id', [diner.id, moderator.id]);
    expect(roles.data).toEqual([{ user_id: moderator.id, role: 'moderator' }]);
  });

  it('lets an admin use existing moderation RPCs and bounds the period', async () => {
    const admin = await user('admin');
    expect((await admin.client.rpc('is_moderator')).data).toBe(true);
    const reports = await admin.client.rpc('list_open_content_reports', {
      p_limit: 5,
      p_offset: 0,
    });
    expect(reports.error).toBeNull();

    for (const days of [-1, 0, 31, 2147483647]) {
      expect((await health(admin, days)).days).toBe(7);
    }
    expect((await health(admin, null)).days).toBe(7);
    expect((await health(admin, 30)).days).toBe(30);
  });

  it('counts cache hits only when scan-receipt serves a cached result', async () => {
    const admin = await user('admin');
    const diner = await user();
    const before = await health(admin);

    const cached = await service.from('receipt_scan_cache').insert({
      user_id: diner.id,
      image_hash: 'reviewcache1234',
      result: {
        restaurantName: 'Cache Test',
        items: [
          { name: 'LANE Ave', price: 7.58, quantity: 1, lineTotal: 7.58, calories: null },
          { name: 'Taco', price: 3, quantity: 1, lineTotal: 3, calories: null },
        ],
      },
    });
    expect(cached.error).toBeNull();
    const written = await health(admin);
    expect(total(written, 'cached_scans')).toBe(total(before, 'cached_scans'));

    for (let i = 0; i < 2; i += 1) {
      const response = await diner.client.functions.invoke('scan-receipt', {
        body: { imageHash: 'reviewcache1234' },
      });
      expect(response.error).toBeNull();
      expect(response.data?.cached).toBe(true);
      expect((response.data?.receipt?.items ?? []).map((item: { name: string }) => item.name)).toEqual(['Taco']);
    }
    const week = await health(admin, 7);
    expect(total(week, 'cached_scans')).toBe(total(before, 'cached_scans') + 2);
    expect(total(await health(admin, 1), 'cached_scans')).toBeGreaterThanOrEqual(2);
    expect(total(week, 'fresh_scans')).toBe(total(before, 'fresh_scans'));
  });

  it('records one refund per successful refund and none without a charged scan', async () => {
    const diner = await user();
    expect((await service.rpc('consume_receipt_scan', { p_user_id: diner.id })).error).toBeNull();

    const first = await service.rpc('refund_receipt_scan', { p_user_id: diner.id });
    expect(first.error).toBeNull();
    expect(first.data[0].refunded).toBe(true);
    const second = await service.rpc('refund_receipt_scan', { p_user_id: diner.id });
    expect(second.error).toBeNull();
    expect(second.data[0].refunded).toBe(false);

    const rows = await service.from('receipt_scan_refunds').select('id').eq('user_id', diner.id);
    expect(rows.data).toHaveLength(1);
  });

  it('retains historical export counts after export rate-limit rows are pruned', async () => {
    const moderator = await user('moderator');
    const diner = await user();
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const day = old.toISOString().slice(0, 10);
    const countFor = (data: Health) =>
      data.exports_by_day.find((row) => row.day.slice(0, 10) === day)?.count ?? 0;

    const before = countFor(await health(moderator, 7));
    const inserted = await service.from('data_export_events').insert({
      user_id: diner.id,
      created_at: old.toISOString(),
    });
    expect(inserted.error).toBeNull();
    expect(countFor(await health(moderator, 7))).toBe(before + 1);

    const todayBefore = (await health(moderator, 7)).exports_by_day.slice(-1)[0].count;
    const exported = await diner.client.rpc('export_my_data');
    expect(exported.error).toBeNull();

    const remaining = await service
      .from('data_export_events')
      .select('id')
      .eq('user_id', diner.id);
    expect(remaining.data).toHaveLength(1);

    const after = await health(moderator, 7);
    expect(countFor(after)).toBe(before + 1);
    expect(after.exports_by_day.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.day))).toBe(true);
    expect(after.exports_by_day.slice(-1)[0].count).toBe(todayBefore + 1);
  });

  it('redacts tokens and emails from top error messages', async () => {
    const moderator = await user('moderator');
    const batches: Array<Array<[string, string]>> = [
      [
        ['Bearer abcdef.secretvalue', 'abcdef.secretvalue'],
        ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sigvalue', 'sigvalue'],
        ['{"access_token":"shortsecret"}', 'shortsecret'],
        ['password=huntertwo', 'huntertwo'],
        ['key sb_secret_abc123XYZ', 'abc123XYZ'],
      ],
      [
        ['https://example.test/reset?code=privatecode', 'privatecode'],
        ['mail dîner@example.com', 'example.com'],
        ['mail diner%40example.com', 'example.com'],
        ['id 11111111-1111-4111-8111-111111111111', '11111111-1111'],
        ['opaque abcdefghijklmnopqrstuvwxyz0123456789', 'abcdefghijklmnopqrstuvwxyz'],
      ],
    ];

    for (const [batchIndex, batch] of batches.entries()) {
      const messages = batch.map(([value], index) =>
        ['redactcase', batchIndex, index, value].join(' '),
      );
      errorMessages.push(...messages);
      // Repeat each case so these rows outrank ordinary existing errors.
      const countBefore = (await health(moderator, 1)).top_errors[0]?.count ?? 0;
      const repeats = Math.max(2, countBefore + 1);
      const rows = messages.flatMap((message) =>
        Array.from({ length: repeats }, () => ({ message })),
      );
      const inserted = await service.from('app_errors').insert(rows);
      expect(inserted.error).toBeNull();

      const result = (await health(moderator, 1)).top_errors;
      for (const [index, [, secret]] of batch.entries()) {
        const prefix = ['redactcase', batchIndex, index, ''].join(' ');
        const row = result.find((item) => item.message.startsWith(prefix));
        expect(row).toBeDefined();
        expect(row?.message).toContain('[redacted]');
        expect(row?.message).not.toContain(secret);
        expect((row?.message ?? '').length).toBeLessThanOrEqual(80);
      }
      await service.from('app_errors').delete().in('message', messages);
    }
  });
});
