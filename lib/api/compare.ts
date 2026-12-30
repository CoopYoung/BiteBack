import { supabase } from '@/lib/supabase';
import { withOfflineCache } from '@/lib/api/cache';
import { demoCompareRestaurants, isDemoMode } from '@/lib/demo';
import {
  COMPARE_RESTAURANT_LIMIT,
  compareRestaurantId,
  restaurantCompareFromPayload,
  type CompareRestaurantRef,
  type RestaurantCompareResult,
} from '@/lib/compareRestaurants';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';

function normalizeRefs(restaurants: CompareRestaurantRef[]): CompareRestaurantRef[] {
  const seen = new Set<string>();
  const next: CompareRestaurantRef[] = [];
  for (const row of restaurants) {
    const restaurantName = row.restaurantName.trim();
    const city = row.city.trim();
    if (!restaurantKey(restaurantName) || !cityKey(city)) continue;
    const id = compareRestaurantId(restaurantName, city);
    if (seen.has(id)) continue;
    seen.add(id);
    next.push({ restaurantName, city });
    if (next.length >= COMPARE_RESTAURANT_LIMIT) break;
  }
  return next;
}

/** Aggregate comparison for two or three restaurants. Never returns receipts or diner ids. */
export async function fetchRestaurantCompare(
  restaurants: CompareRestaurantRef[],
): Promise<RestaurantCompareResult> {
  const picked = normalizeRefs(restaurants);
  if (picked.length === 0) return { restaurants: [], sharedDishes: [] };
  if (isDemoMode()) return demoCompareRestaurants(picked);
  const cacheKey = `cache:compare-restaurants:${picked
    .map((row) => compareRestaurantId(row.restaurantName, row.city))
    .join(',')}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase.rpc('compare_restaurants', {
        p_restaurants: picked.map((row) => row.restaurantName),
        p_cities: picked.map((row) => row.city),
      });
      if (error) throw error;
      return restaurantCompareFromPayload(data);
    },
    'Failed to compare restaurants',
    { skipUnreadableCache: true },
  );
}

export type { CompareRestaurantRef, RestaurantCompareResult };
