import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import {
  demoDishFavorites,
  demoRestaurantFavorites,
  demoSetDishFavorite,
  demoSetRestaurantFavorite,
  isDemoMode,
} from '@/lib/demo';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { itemKey } from '@/lib/ratings';
import { CITY_MAX, ITEM_NAME_MAX, RESTAURANT_NAME_MAX } from '@/lib/textLimits';
import type { DishFavorite, RestaurantFavorite } from '@/types';
import { maybeAskPushAfterSave } from '@/lib/api/push';

export type { DishFavorite, RestaurantFavorite };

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
    if (saved) void maybeAskPushAfterSave(userId);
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
      void maybeAskPushAfterSave(userId);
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

/** Saved dishes for the signed-in diner, newest first. */
export async function fetchDishFavorites(userId: string): Promise<DishFavorite[]> {
  if (isDemoMode()) return demoDishFavorites(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('dish_favorites')
        .select('city_key, restaurant_key, item_key, item_name, restaurant_name, city, created_at')
        .eq('user_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as DishFavorite[]).sort((left, right) =>
      left.created_at < right.created_at ? 1 : left.created_at > right.created_at ? -1 : 0,
    );
  } catch (error) {
    throw new Error(
      `Failed to fetch saved dishes: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Save or remove a dish. Keys are normalized on the server. */
export async function setDishFavorite(
  userId: string,
  dish: { itemName: string; restaurantName: string; city: string },
  saved: boolean,
): Promise<void> {
  if (isDemoMode()) {
    demoSetDishFavorite(userId, dish, saved);
    if (saved) void maybeAskPushAfterSave(userId);
    return;
  }
  const item = itemKey(dish.itemName);
  const restaurant = restaurantKey(dish.restaurantName);
  const city = cityKey(dish.city);
  if (!item || !restaurant || !city) {
    throw new Error('Failed to update saved dish: Dish, restaurant, and city are required');
  }
  try {
    if (saved) {
      const { error } = await supabase.from('dish_favorites').insert({
        user_id: userId,
        item_name: dish.itemName.trim().slice(0, ITEM_NAME_MAX),
        restaurant_name: dish.restaurantName.trim().slice(0, RESTAURANT_NAME_MAX),
        city: dish.city.trim().slice(0, CITY_MAX),
        item_key: item,
        restaurant_key: restaurant,
        city_key: city,
      });
      const duplicate = (error as { code?: string } | null)?.code === '23505';
      if (error && !duplicate) throw error;
      void maybeAskPushAfterSave(userId);
      return;
    }
    const { error } = await supabase
      .from('dish_favorites')
      .delete()
      .eq('user_id', userId)
      .eq('city_key', city)
      .eq('restaurant_key', restaurant)
      .eq('item_key', item);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update saved dish: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
