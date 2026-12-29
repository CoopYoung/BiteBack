import { restaurantKey } from '@/lib/restaurantKeys';
import { nearbyRestaurantSpots, type RestaurantSpot } from '@/lib/restaurants';

/**
 * Crowd picks: restaurants in the diner's city, best calories per dollar
 * first, skipping places they already scanned. This is not a trained model.
 */
export function crowdPicks(
  spots: RestaurantSpot[],
  city: string | null | undefined,
  scannedNames: string[],
  limit: number,
): RestaurantSpot[] {
  const scanned = new Set(scannedNames.map((name) => restaurantKey(name)).filter((key) => key.length > 0));
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  const seen = new Set<string>();
  const picks: RestaurantSpot[] = [];
  for (const spot of nearbyRestaurantSpots(spots, city)) {
    const key = restaurantKey(spot.restaurantName);
    if (key.length === 0 || scanned.has(key) || seen.has(key)) continue;
    seen.add(key);
    picks.push(spot);
    if (picks.length === cap) break;
  }
  return picks;
}
