import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, service, signOutApi, type TestUser } from './helpers';

const anon = () => createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL as string,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

describe('receipt pin privacy', () => {
  let users: TestUser[] = [];

  beforeEach(async () => {
    users = await Promise.all([
      createTestUser('Austincity'),
      createTestUser('Austincity'),
      createTestUser('Austincity'),
      createTestUser('Austincity'),
    ]);
  }, 60000);

  afterEach(async () => {
    await signOutApi();
    await Promise.all(users.splice(0).map((user) => removeUser(user.id)));
  });

  async function insert(
    user: TestUser,
    name: string,
    lat: number | string | null,
    lng: number | string | null,
  ): Promise<string> {
    const result = await user.client.from('receipts').insert({
      user_id: user.id,
      restaurant_name: name,
      location_city: 'Privacycity',
      location_lat: lat,
      location_lng: lng,
      subtotal: 10,
      total: 10,
      total_calories: 1000,
      calories_per_dollar: 100,
      value_score: 100,
    }).select('id').single();
    if (result.error) throw new Error(result.error.message);
    return result.data.id as string;
  }

  it('rounds and validates direct inserts and updates on the server', async () => {
    const [owner] = users;
    const id = await insert(owner, 'Server Round', 12.345678, -45.678912);
    const read = async () => {
      const result = await owner.client.from('receipts')
        .select('location_lat, location_lng').eq('id', id).single();
      expect(result.error).toBeNull();
      return result.data!;
    };
    expect(await read()).toEqual({ location_lat: 12.35, location_lng: -45.68 });

    expect((await owner.client.from('receipts')
      .update({ location_lat: -12.345678, location_lng: 45.678912 }).eq('id', id)).error).toBeNull();
    expect(await read()).toEqual({ location_lat: -12.35, location_lng: 45.68 });

    for (const [lat, lng] of [
      [90.01, 1], [1, -180.01], [1, null], [null, 1], ['NaN', 1],
    ] as Array<[number | string | null, number | string | null]>) {
      const invalid = await insert(owner, 'Invalid Pin', lat, lng);
      const stored = await service.from('receipts')
        .select('location_lat, location_lng').eq('id', invalid).single();
      expect(stored.data).toEqual({ location_lat: null, location_lng: null });
    }
  }, 60000);

  it('publishes only locations supported by three distinct diners and exports only your own pins', async () => {
    const [a, b, c, viewer] = users;
    const first = await insert(a, 'Shared Privacy Grill', -40.1234, 70.1234);
    await insert(a, 'Shared Privacy Grill', -40.1234, 70.1234);
    await insert(a, 'Shared Privacy Grill', -40.1234, 70.1234);

    const nearby = async () => {
      const result = await viewer.client.rpc('list_nearby_restaurants', {
        p_lat: -40.12, p_lng: 70.12, p_radius_km: 25,
      });
      expect(result.error).toBeNull();
      return (result.data ?? []) as Array<Record<string, unknown>>;
    };
    const spot = async () => {
      const result = await viewer.client.rpc('list_restaurant_spots', { p_city: 'Privacycity' });
      expect(result.error).toBeNull();
      return ((result.data ?? []) as Array<Record<string, unknown>>)
        .find((row) => row.restaurant_name === 'Shared Privacy Grill');
    };

    expect(await nearby()).toEqual([]);
    expect((await spot())?.location_lat).toBeNull();

    await insert(b, 'Shared Privacy Grill', -40.12, 70.12);
    expect(await nearby()).toEqual([]);
    expect((await spot())?.location_lat).toBeNull();

    await insert(c, 'Shared Privacy Grill', -40.12, 70.12);
    await insert(a, 'Shared Privacy Grill', -40.20, 70.12);
    const rows = await nearby();
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].location_lat)).toBe(-40.12);
    expect(Number(rows[0].location_lng)).toBe(70.12);
    expect(rows[0]).not.toHaveProperty('user_id');

    const outlier = await viewer.client.rpc('list_nearby_restaurants', {
      p_lat: -40.20, p_lng: 70.12, p_radius_km: 0.5,
    });
    expect(outlier.error).toBeNull();
    expect(outlier.data).toEqual([]);

    expect(Number((await spot())?.location_lat)).toBe(-40.12);
    expect(Number((await spot())?.location_lng)).toBe(70.12);

    const publicSpots = await anon().rpc('list_restaurant_spots', { p_city: 'Privacycity' });
    expect(publicSpots.error).toBeNull();
    expect(publicSpots.data.length).toBeGreaterThan(0);
    for (const row of publicSpots.data) {
      expect(row.location_lat).toBeNull();
      expect(row.location_lng).toBeNull();
    }
    expect((await anon().rpc('list_nearby_restaurants', {
      p_lat: -40.12, p_lng: 70.12,
    })).error).not.toBeNull();

    const direct = await viewer.client.from('receipts')
      .select('id, location_lat, location_lng').eq('id', first);
    expect(direct.data ?? []).toEqual([]);

    const ownExport = await a.client.rpc('export_my_data');
    expect(ownExport.error).toBeNull();
    expect(ownExport.data.receipts).toHaveLength(4);
    expect(ownExport.data.receipts.every((r: { user_id: string }) => r.user_id === a.id)).toBe(true);
    expect(ownExport.data.receipts.find((r: { id: string }) => r.id === first))
      .toMatchObject({ location_lat: -40.12, location_lng: 70.12 });

    const otherExport = await viewer.client.rpc('export_my_data');
    expect(otherExport.error).toBeNull();
    expect(otherExport.data.receipts).toEqual([]);

    const deleted = await c.client.rpc('delete_own_account');
    expect(deleted.error).toBeNull();
    const remaining = await service.from('receipts').select('id').eq('user_id', c.id);
    expect(remaining.data).toEqual([]);
    expect(await nearby()).toEqual([]);
    expect((await spot())?.location_lat).toBeNull();
  }, 60000);
});
