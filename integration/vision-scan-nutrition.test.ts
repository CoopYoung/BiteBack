import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, service, type TestUser } from './helpers';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

describe('vision scan quota and nutrition cache', () => {
  let owner: TestUser;
  let other: TestUser;

  beforeAll(async () => {
    owner = await createTestUser('Austin');
    other = await createTestUser('Dallas');
  });

  afterAll(async () => {
    await removeUser(owner.id);
    await removeUser(other.id);
  });

  it('lets the service role consume a scan and keeps the count private', async () => {
    const consumed = await service.rpc('consume_scan_quota', { p_user_id: owner.id });
    expect(consumed.error).toBeNull();
    expect(consumed.data).toBe(29);

    const own = await owner.client.from('scan_daily_counts').select('scan_count').eq('user_id', owner.id);
    expect(own.error).toBeNull();
    expect(own.data?.[0]?.scan_count).toBe(1);

    const leaked = await other.client.from('scan_daily_counts').select('scan_count').eq('user_id', owner.id);
    expect(leaked.data ?? []).toEqual([]);

    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const anonRead = await anon.from('scan_daily_counts').select('scan_count');
    expect(anonRead.data ?? []).toEqual([]);
  });

  it('rejects a diner calling consume_scan_quota', async () => {
    const denied = await owner.client.rpc('consume_scan_quota', { p_user_id: owner.id });
    expect(denied.error).not.toBeNull();
  });

  it('lets authenticated diners read the nutrition cache and blocks writes', async () => {
    const inserted = await service.rpc('upsert_nutrition_lookup', {
      p_normalized_name: 'integration taco',
      p_food_description: 'Taco, NFS',
      p_fdc_id: 99,
      p_calories_per_serving: 170,
      p_protein_g: 9,
      p_carbs_g: 14,
      p_fat_g: 8,
      p_data_type: 'Survey (FNDDS)',
      p_confidence: 'high',
    });
    expect(inserted.error).toBeNull();

    const read = await owner.client
      .from('nutrition_lookups')
      .select('food_description, calories_per_serving, fdc_id')
      .eq('normalized_name', 'integration taco')
      .maybeSingle();
    expect(read.error).toBeNull();
    expect(read.data?.food_description).toBe('Taco, NFS');

    const write = await owner.client.from('nutrition_lookups').insert({
      normalized_name: 'forged taco',
      food_description: 'Nope',
      calories_per_serving: 1,
      confidence: 'low',
    });
    expect(write.error).not.toBeNull();

    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const anonRead = await anon.from('nutrition_lookups').select('normalized_name');
    expect(anonRead.data ?? []).toEqual([]);
  });
});
