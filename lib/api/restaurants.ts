import { supabase } from '@/lib/supabase';
import { demoRestaurantSpots, isDemoMode } from '@/lib/demo';
import { cityKey } from '@/lib/restaurantKeys';
import { toRestaurantSpot, type RestaurantSpot, type RestaurantSpotRow } from '@/lib/restaurants';
import { withOfflineCache } from '@/lib/api/cache';

const SPOT_PAGE_SIZE = 100;
const SPOT_PAGE_CAP = 20;

export interface RestaurantSpotQuery {
  city?: string | null;
}

/**
 * Aggregate restaurant locations and best scores.
 * Coordinates are optional. Missing lat/lng stays null so the list can
 * still show the restaurant without a map pin.
 * A city asks the database for that city only. Pages until the city is
 * exhausted so the map does not download every city.
 */
export async function fetchRestaurantSpots(
  options: RestaurantSpotQuery = {},
): Promise<RestaurantSpot[]> {
  const city = options.city?.trim() ?? '';
  if (isDemoMode()) {
    const rows = demoRestaurantSpots().map((row) => toRestaurantSpot(row));
    if (!cityKey(city)) return rows;
    return rows.filter((spot) => cityKey(spot.city) === cityKey(city));
  }
  return withOfflineCache(
    `cache:restaurant-spots:${cityKey(city) || 'all'}`,
    async () => {
      const spots: RestaurantSpot[] = [];
      for (let page = 0; page < SPOT_PAGE_CAP; page += 1) {
        const { data, error } = await supabase.rpc('list_restaurant_spots', {
          p_city: city,
          p_limit: SPOT_PAGE_SIZE,
          p_offset: page * SPOT_PAGE_SIZE,
        });
        if (error) throw error;
        const rows = ((data ?? []) as RestaurantSpotRow[]).map(toRestaurantSpot);
        spots.push(...rows);
        if (rows.length < SPOT_PAGE_SIZE) break;
      }
      return spots;
    },
    'Failed to fetch restaurant spots',
    { skipUnreadableCache: true },
  );
}
