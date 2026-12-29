import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fetchRestaurantSpots } from '@/lib/api';

beforeEach(() => {
  resetSupabaseMocks();
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
});

describe('fetchRestaurantSpots', () => {
  it('maps the aggregate rows', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          restaurant_name: 'Taco Stand',
          location_city: 'Austin',
          location_lat: '30.2672',
          location_lng: '-97.7431',
          best_score: '200',
          scan_count: 1,
        },
      ],
      error: null,
    });

    const spots = await fetchRestaurantSpots();
    expect(mockSupabase.rpc).toHaveBeenCalledWith('list_restaurant_spots', {
      p_city: '',
      p_limit: 100,
      p_offset: 0,
    });
    expect(spots[0]?.restaurantName).toBe('Taco Stand');
    expect(spots[0]?.latitude).toBeCloseTo(30.2672);
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });

  it('uses the cache when the query fails', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(
      JSON.stringify([
        {
          restaurantName: 'Cached Grill',
          city: 'Austin',
          latitude: null,
          longitude: null,
          bestScore: 40,
          scanCount: 1,
        },
      ])
    );

    const spots = await fetchRestaurantSpots();
    expect(spots[0]?.restaurantName).toBe('Cached Grill');
    expect(spots[0]?.latitude).toBeNull();
  });
});
