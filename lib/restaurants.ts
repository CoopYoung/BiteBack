import { asNumber } from '@/lib/utils';

export interface RestaurantSpot {
  restaurantName: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  bestScore: number;
  scanCount: number;
}

export interface PinnedRestaurantSpot extends RestaurantSpot {
  latitude: number;
  longitude: number;
}

export interface RestaurantSpotRow {
  restaurant_name: string;
  location_city: string | null;
  location_lat: number | string | null;
  location_lng: number | string | null;
  best_score: number | string | null;
  scan_count: number | string | null;
}

/** Null means the receipt never stored a coordinate. Zero is a real coordinate. */
export function coordinate(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function toRestaurantSpot(row: RestaurantSpotRow): RestaurantSpot {
  return {
    restaurantName: row.restaurant_name,
    city: row.location_city ?? '',
    latitude: coordinate(row.location_lat),
    longitude: coordinate(row.location_lng),
    bestScore: asNumber(row.best_score),
    scanCount: asNumber(row.scan_count),
  };
}

/**
 * Restaurants in the user's city. City matching is exact, same as the
 * leaderboard. An empty city shows every spot.
 */
export function nearbyRestaurantSpots(
  spots: RestaurantSpot[],
  city?: string | null
): RestaurantSpot[] {
  const named = city?.trim() ?? '';
  const filtered =
    named.length > 0 ? spots.filter((spot) => spot.city === named) : spots;
  return [...filtered].sort(
    (left, right) =>
      right.bestScore - left.bestScore || left.restaurantName.localeCompare(right.restaurantName)
  );
}

export function pinnedRestaurantSpots(spots: RestaurantSpot[]): PinnedRestaurantSpot[] {
  return spots.filter((spot): spot is PinnedRestaurantSpot => {
    return spot.latitude != null && spot.longitude != null;
  });
}

export function restaurantSpotKey(spot: RestaurantSpot): string {
  return `${spot.restaurantName}|${spot.city}|${spot.latitude ?? ''}|${spot.longitude ?? ''}`;
}
