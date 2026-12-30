import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchNearbyRestaurants } from '@/lib/api';

jest.mock('@/lib/demo', () => ({
  isDemoMode: () => false,
  demoListNearbyRestaurants: jest.fn(),
}));

beforeEach(() => {
  resetSupabaseMocks();
});

describe('fetchNearbyRestaurants', () => {
  it('sends rounded coordinates to the nearby RPC', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          restaurant_key: 'taco stand',
          city_key: 'austin',
          restaurant_name: 'Taco Stand',
          city: 'Austin',
          location_lat: 30.2672,
          location_lng: -97.7431,
          distance_km: 0.4,
          score: 82,
          band: 'sweet',
          confidence: 'med',
          sample_count: 8,
          signal: 'go',
        },
      ],
      error: null,
    });

    const rows = await fetchNearbyRestaurants(30.2672, -97.7431);
    expect(mockSupabase.rpc).toHaveBeenCalledWith(
      'list_nearby_restaurants',
      expect.objectContaining({ p_lat: 30.27, p_lng: -97.74 }),
    );
    expect(rows[0]?.restaurantName).toBe('Taco Stand');
    expect(rows[0]?.signal).toBe('go');
    expect(rows[0]?.distanceKm).toBeCloseTo(0.4);
  });
});
