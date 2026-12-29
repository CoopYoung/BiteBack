import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import {
  demoRestaurantFavorites,
  demoSetRestaurantFavorite,
  isDemoMode,
} from '@/lib/demo';
import { restaurantKey } from '@/lib/restaurantKeys';
import { RESTAURANT_NAME_MAX } from '@/lib/textLimits';
import type { RestaurantFavorite } from '@/types';

export type { RestaurantFavorite };

/** Saved restaurants for the signed-in diner, newest first. */
export async function fetchRestaurantFavorites(userId: string): Promise<RestaurantFavorite[]> {
  if (isDemoMode()) return demoRestaurantFavorites(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('restaurant_favorites')
        .select('restaurant_key, restaurant_name, created_at')
        .eq('user_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as RestaurantFavorite[]).sort((left, right) =>
      left.created_at < right.created_at ? 1 : left.created_at > right.created_at ? -1 : 0,
    );
  } catch (error) {
    throw new Error(
      `Failed to fetch favorites: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Save or remove a restaurant. The database normalizes the name, so
 * "Taco  Bell" and "taco bell" are the same favorite.
 */
export async function setRestaurantFavorite(
  userId: string,
  restaurantName: string,
  saved: boolean,
): Promise<void> {
  if (isDemoMode()) {
    demoSetRestaurantFavorite(userId, restaurantName, saved);
    return;
  }
  const key = restaurantKey(restaurantName);
  if (key.length === 0) {
    throw new Error('Failed to update favorite: Restaurant name is required');
  }
  try {
    if (saved) {
      const { error } = await supabase.from('restaurant_favorites').insert({
        user_id: userId,
        restaurant_name: restaurantName.trim().slice(0, RESTAURANT_NAME_MAX),
        restaurant_key: key,
      });
      const duplicate = (error as { code?: string } | null)?.code === '23505';
      if (error && !duplicate) throw error;
      return;
    }
    const { error } = await supabase
      .from('restaurant_favorites')
      .delete()
      .eq('user_id', userId)
      .eq('restaurant_key', key);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update favorite: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
