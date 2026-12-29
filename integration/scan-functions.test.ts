import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, signOutApi, type TestUser } from './helpers';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

describe('scan and nutrition functions', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects an anonymous scan and ignores a fake premium flag', async () => {
    const anon = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const denied = await anon.functions.invoke('scan-receipt', { body: { quotaOnly: true } });
    expect(denied.error || denied.data?.ok === false).toBeTruthy();

    const diner = await createTestUser('Austin');
    created.push(diner);
    const quota = await diner.client.functions.invoke('scan-receipt', {
      body: { quotaOnly: true, isPremium: true, is_premium: true },
    });
    expect(quota.error).toBeNull();
    expect(quota.data?.ok).toBe(true);
    expect(quota.data?.quota?.tier).toBe('free');
    expect(quota.data?.quota?.daily_cap).toBe(10);

    const scan = await diner.client.functions.invoke('scan-receipt', {
      body: {
        imageBase64: 'aGVsbG8=',
        mimeType: 'image/jpeg',
        isPremium: true,
      },
    });
    expect(scan.error).toBeNull();
    expect(scan.data?.ok).toBe(false);
    expect(scan.data?.error).toBe('unavailable');
    expect(scan.data?.quota?.tier).toBe('free');
    expect(String(scan.data?.message ?? '')).toContain('Enter the details below');
    expect(JSON.stringify(scan.data)).not.toMatch(/VISION_API_KEY|sk-/);
  });

  it('returns no USDA match when the nutrition secret is unset', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const lookup = await diner.client.functions.invoke('nutrition-lookup', {
      body: { items: [{ name: 'burger', quantity: 1 }] },
    });
    expect(lookup.error).toBeNull();
    expect(lookup.data?.ok).toBe(true);
    expect(lookup.data?.items?.[0]?.found).toBe(false);
  });
});
