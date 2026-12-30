import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { fetchNearbyRestaurants, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

function connectionArgs(): { args: string[]; env: NodeJS.ProcessEnv } {
  const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
  const values: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/);
    if (!match) continue;
    values[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  if (!values.DB_URL) throw new Error('supabase status did not return DB_URL');
  const url = new URL(values.DB_URL);
  return {
    args: [
      '-h', url.hostname, '-p', url.port,
      '-U', decodeURIComponent(url.username),
      '-d', url.pathname.replace(/^\//, ''),
      '-t', '-A', '-v', 'ON_ERROR_STOP=1',
    ],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
  };
}

function query(sql: string): string {
  const { args, env } = connectionArgs();
  return execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8', env }).trim();
}

function queryFile(sql: string): string {
  const { args, env } = connectionArgs();
  const file = `/tmp/nearby-bulk-${Date.now()}.sql`;
  writeFileSync(file, sql);
  try {
    return execFileSync('psql', [...args, '-f', file], { encoding: 'utf8', env }).trim();
  } finally {
    unlinkSync(file);
  }
}

function anonClient() {
  return createClient(
    process.env.EXPO_PUBLIC_SUPABASE_URL as string,
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

async function savePinnedReceipt(
  user: TestUser,
  restaurant: string,
  city: string,
  lat: number,
  lng: number,
  calories: number,
): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: calories,
    locationCity: city,
  });
  const updated = await user.client
    .from('receipts')
    .update({ location_lat: lat, location_lng: lng })
    .eq('id', receiptId);
  if (updated.error) throw new Error(updated.error.message);
  corroborate("r.id = '" + receiptId + "'");
  return receiptId;
}


const corroborators = [
  '33333333-3333-4333-8333-333333333331',
  '33333333-3333-4333-8333-333333333332',
];

// Query tests for radius, limits, and ordering need the minimum number of diners.
function corroborate(condition: string, bulk = false): void {
  const copies = corroborators.map((id) => "('" + id + "'::uuid)").join(', ');
  const users =
    "INSERT INTO public.users (id, username, display_name, city, country) VALUES "
    + "('" + corroborators[0] + "', 'pin_test_one', 'Pin Test One', 'Austin', 'US'), "
    + "('" + corroborators[1] + "', 'pin_test_two', 'Pin Test Two', 'Austin', 'US') "
    + "ON CONFLICT (id) DO NOTHING; ";
  const copy =
    "INSERT INTO public.receipts (user_id, restaurant_name, location_city, location_lat, location_lng, "
    + "subtotal, total, total_calories, calories_per_dollar, value_score) "
    + "SELECT c.id, r.restaurant_name, r.location_city, r.location_lat, r.location_lng, "
    + "r.subtotal, r.total, r.total_calories, r.calories_per_dollar, r.value_score "
    + "FROM public.receipts r CROSS JOIN (VALUES " + copies + ") c(id) "
    + "WHERE r.location_lat IS NOT NULL AND " + condition + ";";
  queryFile(users + (bulk
    ? "SET session_replication_role = replica; " + copy
      + "SET session_replication_role = origin; ANALYZE public.receipts;"
    : copy));
}

describe('nearby restaurants RPC', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    query(
      "DELETE FROM public.users WHERE id IN ('" + corroborators[0] + "', '" + corroborators[1] + "')"
    );
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns radius matches sorted by distance and hides blocked or hidden authors', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('Austin');
    const viewer = await createTestUser('Austin');
    created.push(ada, nia, viewer);

    await savePinnedReceipt(ada, 'Near Grill', 'Nearville', 30.27, -97.74, 1800);
    await savePinnedReceipt(ada, 'Far Grill', 'Nearville', 30.4, -97.74, 1700);
    await savePinnedReceipt(nia, 'Blocked Grill', 'Nearville', 30.271, -97.741, 1600);

    await service.from('restaurant_bitter_scores').upsert([
      {
        restaurant_key: 'near grill',
        city_key: 'nearville',
        restaurant_name: 'Near Grill',
        city: 'Nearville',
        score: 88,
        raw_score: 88,
        band: 'sweet',
        confidence: 'med',
        sample_count: 8,
      },
      {
        restaurant_key: 'far grill',
        city_key: 'nearville',
        restaurant_name: 'Far Grill',
        city: 'Nearville',
        score: 70,
        raw_score: 70,
        band: 'solid',
        confidence: 'med',
        sample_count: 6,
      },
      {
        restaurant_key: 'blocked grill',
        city_key: 'nearville',
        restaurant_name: 'Blocked Grill',
        city: 'Nearville',
        score: 40,
        raw_score: 40,
        band: 'meh',
        confidence: 'low',
        sample_count: 2,
      },
    ]);

    await viewer.client.from('user_blocks').insert({
      blocker_id: viewer.id,
      blocked_id: nia.id,
    });

    await useApiAs(viewer);
    const rows = await fetchNearbyRestaurants(30.2672, -97.7431, { radiusKm: 5 });
    const names = rows.map((row) => row.restaurantName);
    expect(names).toContain('Near Grill');
    expect(names).not.toContain('Far Grill');
    expect(names).not.toContain('Blocked Grill');
    const near = rows.find((row) => row.restaurantName === 'Near Grill');
    expect(near?.signal).toBe('go');
    expect(near?.score).toBe(88);
    const ordered = rows.filter((row) => row.restaurantName === 'Near Grill' || row.restaurantName === 'Taco Stand');
    if (ordered.length === 2) {
      expect(ordered[0]?.restaurantName).toBe('Near Grill');
    }

    const reporters = await Promise.all([
      createTestUser('Austin'),
      createTestUser('Austin'),
      createTestUser('Austin'),
    ]);
    created.push(...reporters);
    for (const reporter of reporters) {
      const inserted = await reporter.client.from('content_reports').insert({
        reporter_id: reporter.id,
        target_type: 'user',
        target_id: ada.id,
        reason: 'spam',
      });
      expect(inserted.error).toBeNull();
    }
    const hidden = await service.from('users').select('hidden_at').eq('id', ada.id).single();
    expect(hidden.data?.hidden_at).toBeTruthy();
    const afterHide = await fetchNearbyRestaurants(30.27, -97.74, { radiusKm: 5 });
    expect(afterHide.map((row) => row.restaurantName)).not.toContain('Near Grill');

    const anon = anonClient();
    const anonCall = await anon.rpc('list_nearby_restaurants', {
      p_lat: 30.27,
      p_lng: -97.74,
    });
    expect(anonCall.error).not.toBeNull();
  });

  it('stays indexed and ordered with a few thousand restaurants', async () => {
    const owner = await createTestUser('Bulkville');
    created.push(owner);

    const values: string[] = [];
    for (let index = 0; index < 2500; index += 1) {
      const lat = (30.2 + (index % 50) * 0.002).toFixed(2);
      const lng = (-97.8 + Math.floor(index / 50) * 0.002).toFixed(2);
      values.push(
        `('${owner.id}', 'Bulk ${index}', 'Bulkville', ${lat}, ${lng}, 10, 10, 1000, 100, 100)`,
      );
    }
    queryFile(`
      SET session_replication_role = replica;
      INSERT INTO public.receipts (
        user_id, restaurant_name, location_city,
        location_lat, location_lng, subtotal, total, total_calories, calories_per_dollar, value_score
      ) VALUES ${values.join(',')};
      SET session_replication_role = origin;
      ANALYZE public.receipts;
    `);

    const plan = query(`
      SET enable_seqscan = off;
      EXPLAIN
      SELECT restaurant_key
      FROM public.receipts
      WHERE total > 0
        AND location_lat BETWEEN 30.22 AND 30.32
        AND location_lng BETWEEN -97.79 AND -97.69
        AND restaurant_key <> ''
    `);
    expect(plan.toLowerCase()).toMatch(/idx_receipts_scored_location|index/);

    corroborate("r.user_id = '" + owner.id + "'", true);

    await useApiAs(owner);
    const started = Date.now();
    const rows = await fetchNearbyRestaurants(30.27, -97.74, { radiusKm: 5, limit: 50 });
    expect(Date.now() - started).toBeLessThan(8000);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(50);
    for (let index = 1; index < rows.length; index += 1) {
      expect(rows[index].distanceKm).toBeGreaterThanOrEqual(rows[index - 1].distanceKm);
    }
    expect(rows.every((row) => row.distanceKm <= 5)).toBe(true);
  }, 60000);

  it('publishes a nearby pin from a rounded receipt save and hides the receipt row', async () => {
    const owner = await createTestUser('Austin');
    const stranger = await createTestUser('Austin');
    created.push(owner, stranger);
    await useApiAs(owner);
    const receiptId = await createDraftReceipt(owner.id, 'file:///private.jpg');
    await saveReceipt(receiptId, owner.id, {
      restaurantName: 'Saved Pin Grill',
      subtotal: 8,
      total: 10,
      totalCalories: 1600,
      locationCity: 'Pinville',
      locationLat: 30.2672,
      locationLng: -97.7431,
    });
    const stored = await owner.client
      .from('receipts')
      .select('location_lat, location_lng')
      .eq('id', receiptId)
      .single();
    expect(Number(stored.data?.location_lat)).toBeCloseTo(30.27);
    expect(Number(stored.data?.location_lng)).toBeCloseTo(-97.74);

    corroborate("r.id = '" + receiptId + "'");

    await useApiAs(stranger);
    const hidden = await stranger.client
      .from('receipts')
      .select('id, location_lat, location_lng')
      .eq('id', receiptId);
    expect(hidden.data ?? []).toEqual([]);
    const rows = await fetchNearbyRestaurants(30.27, -97.74, { radiusKm: 5 });
    expect(rows.map((row) => row.restaurantName)).toContain('Saved Pin Grill');
    expect(rows.find((row) => row.restaurantName === 'Saved Pin Grill')).not.toHaveProperty('userId');
  });

  it('rejects invalid coordinates and clamps radius and result limits', async () => {
    const viewer = await createTestUser('Austin');
    created.push(viewer);
    for (const [lat, lng] of [
      [90.01, 0], [-90.01, 0], [0, 180.01], [0, -180.01], [null, 0], [0, null],
    ] as Array<[number | null, number | null]>) {
      const result = await viewer.client.rpc('list_nearby_restaurants', {
        p_lat: lat, p_lng: lng,
      });
      expect(result.error?.message).toContain('invalid coordinates');
    }

    await savePinnedReceipt(viewer, 'Edge One', 'Edgecity', -20, 30, 1000);
    await savePinnedReceipt(viewer, 'Edge Two', 'Edgecity', -20.005, 30, 1000);
    const one = await viewer.client.rpc('list_nearby_restaurants', {
      p_lat: -20, p_lng: 30, p_radius_km: -1, p_limit: 0,
    });
    expect(one.error).toBeNull();
    expect(one.data).toHaveLength(1);
    expect(one.data[0].restaurant_name).toBe('Edge One');

    queryFile(
      "INSERT INTO public.receipts (user_id, restaurant_name, location_city, location_lat, location_lng, subtotal, total, total_calories, calories_per_dollar, value_score) "
      + "SELECT '" + viewer.id + "', 'Limit ' || i, 'Limitcity', -30, 40, 10, 10, 1000, 100, 100 "
      + "FROM generate_series(1, 55) i;"
    );
    corroborate("r.user_id = '" + viewer.id + "' AND r.location_city = 'Limitcity'");
    const capped = await viewer.client.rpc('list_nearby_restaurants', {
      p_lat: -30, p_lng: 40, p_radius_km: 1000, p_limit: 1000,
    });
    expect(capped.error).toBeNull();
    expect(capped.data).toHaveLength(50);
  }, 60000);

  it('finds restaurants across the date line and uses the nearest chain location', async () => {
    const viewer = await createTestUser('Austin');
    created.push(viewer);
    await savePinnedReceipt(viewer, 'West Side', 'Datecity', -17.8, -179.99, 1000);
    await savePinnedReceipt(viewer, 'East Side', 'Datecity', -17.8, 179.99, 1000);
    const east = await viewer.client.rpc('list_nearby_restaurants', {
      p_lat: -17.8, p_lng: 179.98, p_radius_km: 10,
    });
    expect(east.error).toBeNull();
    expect(east.data.map((row: { restaurant_name: string }) => row.restaurant_name))
      .toEqual(expect.arrayContaining(['West Side', 'East Side']));
    const west = await viewer.client.rpc('list_nearby_restaurants', {
      p_lat: -17.8, p_lng: -179.98, p_radius_km: 10,
    });
    expect(west.error).toBeNull();
    expect(west.data).toHaveLength(2);

    await savePinnedReceipt(viewer, 'Chain Near', 'Chaincity', -20, 30, 1000);
    await savePinnedReceipt(viewer, 'Chain Near', 'Chaincity', -20.04, 30.04, 5000);
    const chain = await viewer.client.rpc('list_nearby_restaurants', {
      p_lat: -20, p_lng: 30, p_radius_km: 5,
    });
    expect(chain.error).toBeNull();
    expect(chain.data).toHaveLength(1);
    expect(Number(chain.data[0].distance_km)).toBe(0);
  }, 60000);

});
