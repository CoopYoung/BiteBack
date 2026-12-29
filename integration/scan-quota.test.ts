import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, service, signOutApi, type TestUser } from './helpers';

async function consume(userId: string) {
  const { data, error } = await service.rpc('consume_receipt_scan', { p_user_id: userId });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as {
    allowed: boolean;
    reason: string;
    scans_used: number;
    scans_remaining: number;
    daily_cap: number;
    tier: string;
  };
}

describe('scan quota tiers', () => {
  const created: TestUser[] = [];

  beforeEach(async () => {
    await service.rpc('sync_scan_quota_settings', {
      p_free_daily_cap: 10,
      p_premium_daily_cap: 100,
      p_global_daily_cap: 2000,
    });
  });

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
    await service.from('receipt_scan_events').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await service.from('receipt_scan_global_daily').delete().gte('scan_count', 0);
  });

  it('gives a free diner 10 scans and rejects the 11th', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    for (let index = 1; index <= 10; index += 1) {
      const row = await consume(diner.id);
      expect(row.allowed).toBe(true);
      expect(row.tier).toBe('free');
      expect(row.scans_used).toBe(index);
      expect(row.daily_cap).toBe(10);
    }

    const blocked = await consume(diner.id);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('limit');
    expect(blocked.scans_used).toBe(10);
    expect(blocked.scans_remaining).toBe(0);
  });

  it('gives a premium diner 100 scans and rejects the 101st', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const { error } = await service.from('users').update({ is_premium: true }).eq('id', diner.id);
    expect(error).toBeNull();
    const premiumQuota = await diner.client.rpc('get_my_scan_quota');
    const premiumRow = Array.isArray(premiumQuota.data) ? premiumQuota.data[0] : premiumQuota.data;
    expect(premiumRow.tier).toBe('premium');
    expect(premiumRow.daily_cap).toBe(100);

    for (let index = 1; index <= 100; index += 1) {
      const row = await consume(diner.id);
      expect(row.allowed).toBe(true);
      expect(row.tier).toBe('premium');
      expect(row.daily_cap).toBe(100);
    }
    const blocked = await consume(diner.id);
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('limit');
    expect(blocked.tier).toBe('premium');
  });

  it('ignores a client premium flag and keeps free limits', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error: flagError } = await diner.client.from('users').update({ is_premium: true }).eq('id', diner.id);
    expect(flagError).not.toBeNull();

    const { data: quota, error } = await diner.client.rpc('get_my_scan_quota');
    expect(error).toBeNull();
    const row = Array.isArray(quota) ? quota[0] : quota;
    expect(row.tier).toBe('free');
    expect(row.daily_cap).toBe(10);

    const fake = await diner.client.rpc('consume_receipt_scan', {
      p_user_id: diner.id,
      is_premium: true,
    });
    expect(fake.error).not.toBeNull();
  });

  it('lets the owner read remaining scans and hides the tables', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await consume(diner.id);

    const { data, error } = await diner.client.rpc('get_my_scan_quota');
    expect(error).toBeNull();
    const row = Array.isArray(data) ? data[0] : data;
    expect(row.scans_used).toBe(1);
    expect(row.scans_remaining).toBe(9);
    expect(row.tier).toBe('free');

    const hidden = await diner.client.from('receipt_scan_events').select('id');
    expect(hidden.data ?? []).toEqual([]);
    const cache = await diner.client.from('nutrition_lookup_cache').select('normalized_name');
    expect(cache.data ?? []).toEqual([]);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const anonQuota = await anon.rpc('get_my_scan_quota');
    expect(anonQuota.error).not.toBeNull();
  });

  it('refunds a charged scan and rejects a client refund', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const charged = await consume(diner.id);
    expect(charged.scans_used).toBe(1);
    expect(charged.scans_remaining).toBe(9);

    const { data, error } = await service.rpc('refund_receipt_scan', { p_user_id: diner.id });
    expect(error).toBeNull();
    const row = Array.isArray(data) ? data[0] : data;
    expect(row.refunded).toBe(true);
    expect(row.scans_used).toBe(0);
    expect(row.scans_remaining).toBe(10);

    const again = await service.rpc('refund_receipt_scan', { p_user_id: diner.id });
    const empty = Array.isArray(again.data) ? again.data[0] : again.data;
    expect(empty.refunded).toBe(false);
    expect(empty.scans_used).toBe(0);

    const clientRefund = await diner.client.rpc('refund_receipt_scan', { p_user_id: diner.id });
    expect(clientRefund.error).not.toBeNull();
  });

  it('returns busy when the global cap is hit', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await service.rpc('sync_scan_quota_settings', {
      p_free_daily_cap: 10,
      p_premium_daily_cap: 100,
      p_global_daily_cap: 1,
    });
    const first = await consume(diner.id);
    expect(first.allowed).toBe(true);
    const second = await consume(diner.id);
    expect(second.allowed).toBe(false);
    expect(second.reason).toBe('busy');
  });
});
