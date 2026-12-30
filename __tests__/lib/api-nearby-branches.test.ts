import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchNearbyRestaurants, nearbyRestaurantId } from '@/lib/api';
import { isDemoMode, demoListNearbyRestaurants } from '@/lib/demo';

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
  demoListNearbyRestaurants: jest.fn(() => []),
}));

beforeEach(() => {
  resetSupabaseMocks();
  (isDemoMode as jest.Mock).mockReturnValue(false);
});

describe('nearby API branches', () => {
  it('returns nothing for an invalid coordinate', async () => {
    await expect(fetchNearbyRestaurants(200, 0)).resolves.toEqual([]);
  });

  it('uses demo rows in demo mode', async () => {
    (isDemoMode as jest.Mock).mockReturnValue(true);
    (demoListNearbyRestaurants as jest.Mock).mockReturnValue([
      {
        restaurantKey: 'crowd kitchen (sample)',
        cityKey: 'austin',
        restaurantName: 'Crowd Kitchen (sample)',
        city: 'Austin',
        latitude: 30.27,
        longitude: -97.74,
        distanceKm: 0.2,
        score: 88,
        band: 'sweet',
        confidence: 'med',
        sampleCount: 8,
        signal: 'go',
      },
    ]);
    const rows = await fetchNearbyRestaurants(30.27, -97.74, { radiusKm: 3, limit: 10 });
    expect(rows).toHaveLength(1);
  });

  it('drops malformed RPC rows and infers a band from the score', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        { restaurant_key: '' },
        {
          restaurant_key: 'plain grill',
          restaurant_name: '',
          city_key: 1,
          city: 2,
          location_lat: '30.27',
          location_lng: '-97.74',
          distance_km: '1.2',
          score: '72',
          band: 'nope',
          confidence: 'nope',
          sample_count: '4',
          signal: 'maybe',
        },
      ],
      error: null,
    });
    const rows = await fetchNearbyRestaurants(30.27, -97.74);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.band).toBe('solid');
    expect(rows[0]?.confidence).toBeNull();
    expect(rows[0]?.signal).toBeNull();
    expect(nearbyRestaurantId(rows[0]!)).toContain('plain grill');
  });
});
