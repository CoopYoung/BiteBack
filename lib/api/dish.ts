import { supabase } from '@/lib/supabase';
import { withOfflineCache } from '@/lib/api/cache';
import { demoFetchDishDetail, isDemoMode } from '@/lib/demo';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { itemKey } from '@/lib/ratings';
import { dishDetailFromRow, type DishDetail, type DishDetailRow } from '@/lib/dishDetail';

export async function fetchDishDetail(
  city: string | null | undefined,
  restaurant: string | null | undefined,
  item: string | null | undefined,
): Promise<DishDetail | null> {
  const cityMatch = cityKey(city);
  const restaurantMatch = restaurantKey(restaurant ?? '');
  const itemMatch = itemKey(item ?? '');
  if (!cityMatch || !restaurantMatch || !itemMatch) return null;
  if (isDemoMode()) return demoFetchDishDetail(cityMatch, restaurantMatch, itemMatch);
  return withOfflineCache(
    `cache:dish-detail:${cityMatch}:${restaurantMatch}:${itemMatch}`,
    async () => {
      const { data, error } = await supabase.rpc('get_dish_detail', {
        p_city: city ?? '',
        p_restaurant: restaurant ?? '',
        p_item: item ?? '',
      });
      if (error) throw error;
      const row = Array.isArray(data)
        ? ((data[0] ?? null) as DishDetailRow | null)
        : ((data ?? null) as DishDetailRow | null);
      return dishDetailFromRow(row);
    },
    'Failed to fetch dish detail',
    { skipUnreadableCache: true },
  );
}

export type { DishDetail };
