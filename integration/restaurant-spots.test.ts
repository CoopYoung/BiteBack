import { createClient } from '@supabase/supabase-js';
import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

interface SpotRow {
  restaurant_name: string;
  location_lat: number | string | null;
}

function spotRows(data: unknown): SpotRow[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((row) => {
    if (typeof row !== 'object' || row == null || !('restaurant_name' in row)) return [];
    const name = row.restaurant_name;
    if (typeof name !== 'string') return [];
    const latitude = 'location_lat' in row ? row.location_lat : null;
    return [
      {
        restaurant_name: name,
        location_lat: typeof latitude === 'number' || typeof latitude === 'string' ? latitude : null,
      },
    ];
  });
}

describe('restaurant spot reads', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns seeded pins and hides another diner’s receipt row', async () => {
    const diner = await createTestUser('Austin');
    const stranger = await createTestUser('Austin');
    created.push(diner, stranger);
    await useApiAs(diner);

    const receiptId = await createDraftReceipt(diner.id, 'file:///private.jpg');
    await saveReceipt(receiptId, diner.id, {
      restaurantName: 'Private Tacos',
      subtotal: 8,
      total: 10,
      totalCalories: 500,
      locationCity: 'Austin',
    });
    await diner.client
      .from('receipts')
      .update({ location_lat: 30.27, location_lng: -97.74 })
      .eq('id', receiptId);

    const { data: spots, error } = await stranger.client.rpc('list_restaurant_spots');
    expect(error).toBeNull();
    const names = spotRows(spots).map((spot) => spot.restaurant_name);
    expect(names).toEqual(expect.arrayContaining(['Taco Stand', 'Salad Bar', 'Private Tacos']));
    const taco = spotRows(spots).find((spot) => spot.restaurant_name === 'Taco Stand');
    expect(Number(taco?.location_lat)).toBeCloseTo(30.27);
    const privateSpot = spotRows(spots).find((spot) => spot.restaurant_name === 'Private Tacos');
    expect(privateSpot?.location_lat).toBeNull();
    expect(taco).not.toHaveProperty('image_url');
    expect(taco).not.toHaveProperty('raw_ocr_text');
    expect(taco).not.toHaveProperty('user_id');

    const { data: hidden } = await stranger.client
      .from('receipts')
      .select('id, location_lat, image_url')
      .eq('id', receiptId);
    expect(hidden).toEqual([]);

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const { data: publicSpots, error: anonError } = await anon.rpc('list_restaurant_spots');
    expect(anonError).toBeNull();
    expect((spotRows(publicSpots)).map((spot) => spot.restaurant_name)).toContain('Taco Stand');
    expect(spotRows(publicSpots).every((spot) => spot.location_lat === null)).toBe(true);
  });
});
