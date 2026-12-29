import { supabase } from '@/lib/supabase';
import { fetchRestaurantBitterScore } from '@/lib/api/bitter';
import { withOfflineCache } from '@/lib/api/cache';
import {
  demoFetchDiscoverCities,
  demoFetchDiscoverLists,
  demoFetchRestaurantBitterWeeks,
  demoSearchCityRestaurants,
  isDemoMode,
} from '@/lib/demo';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import {
  DISCOVER_LIST_LIMIT,
  DISCOVER_SEARCH_PAGE_SIZE,
  DISCOVER_SPARKLINE_WEEKS,
  normalizeDiscoverSearch,
  sparklineFromSnapshots,
  utcWeekStart,
  type BitterWeekSnapshot,
  type DiscoverCity,
  type DiscoverListKind,
  type DiscoverRestaurant,
} from '@/lib/discover';
import { bitterBand, type BitterBand, type BitterConfidence } from '@/lib/bitterScale';

interface DiscoverRow {
  restaurant_key?: unknown;
  city_key?: unknown;
  restaurant_name?: unknown;
  city?: unknown;
  score?: unknown;
  band?: unknown;
  confidence?: unknown;
  sample_count?: unknown;
  review_count?: unknown;
  score_delta?: unknown;
  sparkline?: unknown;
}

interface WeekRow {
  restaurant_key?: unknown;
  city_key?: unknown;
  week_start?: unknown;
  score?: unknown;
  band?: unknown;
  sample_count?: unknown;
}

function asFinite(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asBand(value: unknown, score: number): BitterBand {
  if (value === 'sweet' || value === 'solid' || value === 'meh' || value === 'bitter') {
    return value;
  }
  return bitterBand(score);
}

function asConfidence(value: unknown): BitterConfidence {
  if (value === 'high' || value === 'med') return value;
  return 'low';
}

function asSparkline(value: unknown): Array<number | null> {
  let points: unknown[] = [];
  if (Array.isArray(value)) {
    points = value;
  } else if (typeof value === 'string' && value.startsWith('{') && value.endsWith('}')) {
    points = value
      .slice(1, -1)
      .split(',')
      .map((part) => (part === 'NULL' || part === '' ? null : part));
  }
  const parsed = points.map((point) => asFinite(point));
  while (parsed.length < DISCOVER_SPARKLINE_WEEKS) parsed.unshift(null);
  return parsed.slice(-DISCOVER_SPARKLINE_WEEKS);
}

function asDiscoverRow(row: DiscoverRow): DiscoverRestaurant | null {
  const score = asFinite(row.score);
  const key = typeof row.restaurant_key === 'string' ? row.restaurant_key : '';
  if (score == null || !key) return null;
  return {
    restaurantKey: key,
    cityKey: typeof row.city_key === 'string' ? row.city_key : '',
    restaurantName:
      typeof row.restaurant_name === 'string' && row.restaurant_name
        ? row.restaurant_name
        : key,
    city: typeof row.city === 'string' ? row.city : '',
    score,
    band: asBand(row.band, score),
    confidence: asConfidence(row.confidence),
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count) ?? 0)),
    reviewCount: Math.max(0, Math.floor(asFinite(row.review_count) ?? 0)),
    scoreDelta: asFinite(row.score_delta),
    sparkline: asSparkline(row.sparkline),
  };
}

function asWeek(row: WeekRow): BitterWeekSnapshot | null {
  const score = asFinite(row.score);
  const key = typeof row.restaurant_key === 'string' ? row.restaurant_key : '';
  const week =
    typeof row.week_start === 'string'
      ? row.week_start.slice(0, 10)
      : row.week_start instanceof Date
        ? row.week_start.toISOString().slice(0, 10)
        : '';
  if (score == null || !key || !week) return null;
  return {
    restaurantKey: key,
    cityKey: typeof row.city_key === 'string' ? row.city_key : '',
    weekStart: week,
    score,
    band: asBand(row.band, score),
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count) ?? 0)),
  };
}

export async function fetchDiscoverCities(): Promise<DiscoverCity[]> {
  if (isDemoMode()) return demoFetchDiscoverCities();
  return withOfflineCache(
    'cache:discover-cities',
    async () => {
      const { data, error } = await supabase.rpc('list_discover_cities');
      if (error) throw error;
      return ((data ?? []) as Array<{ city_key?: unknown; city?: unknown }>)
        .map((row) => ({
          cityKey: typeof row.city_key === 'string' ? row.city_key : '',
          city: typeof row.city === 'string' ? row.city : '',
        }))
        .filter((row) => row.cityKey);
    },
    'Failed to fetch Discover cities',
    { skipUnreadableCache: true },
  );
}

export async function fetchDiscoverList(
  city: string | null | undefined,
  list: DiscoverListKind,
  options: { limit?: number; offset?: number } = {},
): Promise<DiscoverRestaurant[]> {
  if (isDemoMode()) return demoFetchDiscoverLists(city)[list];
  const limit = options.limit ?? DISCOVER_LIST_LIMIT;
  const offset = options.offset ?? 0;
  return withOfflineCache(
    `cache:discover:${cityKey(city) || 'all'}:${list}:${limit}:${offset}`,
    async () => {
      const { data, error } = await supabase.rpc('list_discover_restaurants', {
        p_city: city ?? '',
        p_list: list,
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw error;
      return ((data ?? []) as DiscoverRow[])
        .map(asDiscoverRow)
        .filter((row): row is DiscoverRestaurant => row != null);
    },
    'Failed to fetch Discover list',
    { skipUnreadableCache: true },
  );
}

export async function fetchDiscoverLists(
  city?: string | null,
): Promise<Record<DiscoverListKind, DiscoverRestaurant[]>> {
  if (isDemoMode()) return demoFetchDiscoverLists(city);
  const [goNow, hiddenGems, slipping, avoid] = await Promise.all([
    fetchDiscoverList(city, 'go_now'),
    fetchDiscoverList(city, 'hidden_gems'),
    fetchDiscoverList(city, 'slipping'),
    fetchDiscoverList(city, 'avoid'),
  ]);
  return {
    go_now: goNow,
    hidden_gems: hiddenGems,
    slipping,
    avoid,
  };
}

export async function searchCityRestaurants(
  city: string | null | undefined,
  query: string,
  options: { limit?: number; offset?: number } = {},
): Promise<DiscoverRestaurant[]> {
  const trimmed = normalizeDiscoverSearch(query);
  if (!cityKey(city) || !trimmed) return [];
  const limit = options.limit ?? DISCOVER_SEARCH_PAGE_SIZE;
  const offset = options.offset ?? 0;
  if (isDemoMode()) return demoSearchCityRestaurants(city, trimmed, { limit, offset });
  return withOfflineCache(
    `cache:discover-search:${cityKey(city)}:${trimmed}:${limit}:${offset}`,
    async () => {
      const { data, error } = await supabase.rpc('search_city_restaurants', {
        p_city: city ?? '',
        p_query: trimmed,
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw error;
      return ((data ?? []) as DiscoverRow[])
        .map(asDiscoverRow)
        .filter((row): row is DiscoverRestaurant => row != null);
    },
    'Failed to search restaurants',
    { skipUnreadableCache: true },
  );
}

export async function fetchRestaurantBitterWeeks(
  restaurantName: string,
  city?: string | null,
): Promise<BitterWeekSnapshot[]> {
  const name = restaurantName.trim();
  if (!name) return [];
  if (isDemoMode()) return demoFetchRestaurantBitterWeeks(name, city);
  return withOfflineCache(
    `cache:bitter-weeks:${restaurantKey(name)}:${cityKey(city) || 'all'}`,
    async () => {
      const { data, error } = await supabase.rpc('list_restaurant_bitter_weeks', {
        p_restaurant: name,
        p_city: city ?? '',
      });
      if (error) throw error;
      return ((data ?? []) as WeekRow[])
        .map(asWeek)
        .filter((row): row is BitterWeekSnapshot => row != null);
    },
    'Failed to fetch Bitter Scale history',
    { skipUnreadableCache: true },
  );
}

export async function fetchRestaurantSparkline(
  restaurantName: string,
  city?: string | null,
): Promise<Array<number | null>> {
  const weeks = await fetchRestaurantBitterWeeks(restaurantName, city);
  // Match the score shown on the restaurant page when no city was supplied.
  let resolvedCity = cityKey(city);
  if (!resolvedCity && weeks.length > 0) {
    const current = await fetchRestaurantBitterScore(restaurantName, city);
    resolvedCity = current?.cityKey ?? weeks[0].cityKey;
  }
  return sparklineFromSnapshots(
    weeks,
    restaurantKey(restaurantName),
    resolvedCity,
    new Date(),
  );
}

export { utcWeekStart };
export type { BitterWeekSnapshot, DiscoverCity, DiscoverListKind, DiscoverRestaurant };
