import { supabase } from '@/lib/supabase';
import { isDemoMode } from '@/lib/demo';
import { withOfflineCache } from '@/lib/api/cache';
import {
  priceHistorySince,
  toFiniteNumber,
  type MedianBaseline,
  type PriceHistoryPoint,
} from '@/lib/prices';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';

export interface PriceOutlookData {
  history: PriceHistoryPoint[];
  medians: MedianBaseline[];
}

interface PriceHistoryDbRow {
  item_name: string;
  week_start: string;
  average_price: unknown;
  sample_count: unknown;
}

interface MedianDbRow {
  item_name: string;
  average_price: unknown;
  median_price: unknown;
  sample_count: unknown;
}

/**
 * Weekly crowd prices for a restaurant, plus the current item_medians baseline.
 * History is the last 26 weeks. A city also includes scans stored with no city.
 */
export async function fetchPriceOutlookData(
  restaurantName: string,
  city?: string
): Promise<PriceOutlookData> {
  const restaurant = restaurantKey(restaurantName);
  if (!restaurant) {
    throw new Error('Failed to fetch price trends: restaurant name is required');
  }
  if (isDemoMode()) return { history: [], medians: [] };

  const cityMatch = cityKey(city);
  const cacheKey = `cache:price-outlook:${restaurant}:${cityMatch}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      let historyQuery = supabase
        .from('item_price_history')
        .select('item_name, week_start, average_price, sample_count')
        .eq('restaurant_key', restaurant);

      if (cityMatch) {
        historyQuery = historyQuery.in('city_key', [cityMatch, '']);
      }

      const { data: historyRows, error: historyError } = await historyQuery
        .gte('week_start', priceHistorySince())
        .order('week_start', { ascending: false })
        .limit(1000);

      if (historyError) throw historyError;

      let medianQuery = supabase
        .from('item_medians')
        .select('item_name, average_price, median_price, sample_count')
        .eq('restaurant_key', restaurant);

      if (cityMatch) {
        medianQuery = medianQuery.in('city_key', [cityMatch, '']);
      }

      const { data: medianRows, error: medianError } = await medianQuery.limit(200);
      if (medianError) throw medianError;

      // Newest weeks are kept when a restaurant exceeds 1,000 item-weeks.
      // Reverse so trend math still sees time in order.
      const history = ((historyRows ?? []) as PriceHistoryDbRow[]).flatMap((row) => {
        const averagePrice = toFiniteNumber(row.average_price);
        const sampleCount = toFiniteNumber(row.sample_count);
        if (averagePrice == null || sampleCount == null || !row.item_name || !row.week_start) {
          return [];
        }
        return [
          {
            itemName: row.item_name,
            weekStart: row.week_start,
            averagePrice,
            sampleCount,
          },
        ];
      }).reverse();

      const medians = ((medianRows ?? []) as MedianDbRow[]).flatMap((row) => {
        if (!row.item_name) return [];
        return [
          {
            itemName: row.item_name,
            averagePrice: toFiniteNumber(row.average_price),
            medianPrice: toFiniteNumber(row.median_price),
            sampleCount: toFiniteNumber(row.sample_count) ?? 0,
          },
        ];
      });

      return { history, medians };
    },
    'Failed to fetch price trends',
  );
}
