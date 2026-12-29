import { supabase } from '@/lib/supabase';
import { withOfflineCache } from '@/lib/api/cache';
import {
  demoFetchCityBitterScores,
  demoFetchItemBitterScores,
  demoFetchRestaurantBitterScore,
  isDemoMode,
} from '@/lib/demo';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import {
  bitterScoreFromRow,
  type BitterScore,
  type BitterScoreRow,
} from '@/lib/bitterScale';

const RESTAURANT_COLUMNS =
  'restaurant_key, city_key, restaurant_name, city, score, raw_score, band, confidence, sample_count, value_score, taste_score, quality_score, portion_score, would_order_again_score, consistency_score';

const ITEM_COLUMNS = `${RESTAURANT_COLUMNS}, item_key`;

function asScores(rows: unknown): BitterScore[] {
  return ((rows ?? []) as BitterScoreRow[])
    .map(bitterScoreFromRow)
    .filter((row): row is BitterScore => row != null);
}

export async function fetchRestaurantBitterScore(
  restaurantName: string,
  city?: string | null,
): Promise<BitterScore | null> {
  const name = restaurantName.trim();
  if (!name) return null;
  if (isDemoMode()) return demoFetchRestaurantBitterScore(name, city);
  return withOfflineCache(
    `cache:bitter-restaurant:${restaurantKey(name)}:${cityKey(city) || 'all'}`,
    async () => {
      let query = supabase
        .from('restaurant_bitter_scores')
        .select(RESTAURANT_COLUMNS)
        .eq('restaurant_key', restaurantKey(name));
      if (cityKey(city)) {
        query = query.eq('city_key', cityKey(city));
      }
      const { data, error } = await query.limit(1);
      if (error) throw error;
      const row = Array.isArray(data) ? ((data[0] ?? null) as BitterScoreRow | null) : null;
      return bitterScoreFromRow(row);
    },
    'Failed to fetch Bitter Scale',
    { skipUnreadableCache: true },
  );
}

export async function fetchItemBitterScores(
  restaurantName: string,
  city?: string | null,
): Promise<BitterScore[]> {
  const name = restaurantName.trim();
  if (!name) return [];
  if (isDemoMode()) return demoFetchItemBitterScores(name, city);
  return withOfflineCache(
    `cache:bitter-items:${restaurantKey(name)}:${cityKey(city) || 'all'}`,
    async () => {
      let query = supabase
        .from('item_bitter_scores')
        .select(ITEM_COLUMNS)
        .eq('restaurant_key', restaurantKey(name));
      if (cityKey(city)) {
        query = query.eq('city_key', cityKey(city));
      }
      const { data, error } = await query.order('item_key');
      if (error) throw error;
      return asScores(data);
    },
    'Failed to fetch item Bitter Scale',
    { skipUnreadableCache: true },
  );
}

export async function fetchCityBitterScores(city?: string | null): Promise<BitterScore[]> {
  if (isDemoMode()) return demoFetchCityBitterScores(city);
  return withOfflineCache(
    `cache:bitter-city:${cityKey(city) || 'all'}`,
    async () => {
      let query = supabase.from('restaurant_bitter_scores').select(RESTAURANT_COLUMNS);
      if (cityKey(city)) {
        query = query.eq('city_key', cityKey(city));
      }
      const { data, error } = await query;
      if (error) throw error;
      return asScores(data);
    },
    'Failed to fetch Bitter Scale list',
    { skipUnreadableCache: true },
  );
}

export type { BitterScore };
