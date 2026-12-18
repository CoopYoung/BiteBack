import { supabase } from '@/lib/supabase';
import { demoRestaurantSpots, isDemoMode } from '@/lib/demo';
import { toRestaurantSpot, type RestaurantSpot, type RestaurantSpotRow } from '@/lib/restaurants';
import { withOfflineCache } from '@/lib/api/cache';

/**
 * Aggregate restaurant locations and best scores.
 * Coordinates are optional. Missing lat/lng stays null so the list can
 * still show the restaurant without a map pin.
 */
export async function fetchRestaurantSpots(): Promise<RestaurantSpot[]> {
  if (isDemoMode()) return demoRestaurantSpots().map((row) => toRestaurantSpot(row));
  return withOfflineCache(
    'cache:restaurant-spots',
    async () => {
      const { data, error } = await supabase.rpc('list_restaurant_spots');
      if (error) throw error;
      return ((data ?? []) as RestaurantSpotRow[]).map(toRestaurantSpot);
    },
    'Failed to fetch restaurant spots',
    { skipUnreadableCache: true },
  );
}
