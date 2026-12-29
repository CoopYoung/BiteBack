import { supabase } from '@/lib/supabase';
import {
  demoLeaderboard,
  demoScopedDinerLeaderboard,
  demoScopedRestaurantLeaderboard,
  isDemoMode,
} from '@/lib/demo';
import {
  LeaderboardEntry,
  RestaurantLeaderboardEntry,
  ScopedDinerLeaderboard,
} from '@/types';
import { withOfflineCache } from '@/lib/api/cache';
import {
  clampLeaderboardPage,
  type LeaderboardPeriod,
  type LeaderboardScope,
} from '@/lib/leaderboardScope';
import { normalizeCountryCode } from '@/lib/countries';

interface LeaderboardRow {
  rank: number;
  user_id: string;
  display_name: string;
  city: string | null;
  best_score: number;
  total_scans: number;
}

interface ScopedDinerRow extends LeaderboardRow {
  country: string | null;
  viewer_rank: number | null;
}

interface ScopedRestaurantRow {
  rank: number;
  restaurant_key: string;
  city_key: string;
  restaurant_name: string;
  city: string;
  country: string | null;
  score: number;
  band: string;
  confidence: string;
  sample_count: number;
}

/**
 * Fetch leaderboard entries. All-time uses each diner's best score.
 * Weekly uses scored receipts from the last 7 days. Rank is computed
 * for the whole filtered board, then the page is applied.
 */
export async function fetchLeaderboard(
  filter: 'weekly' | 'alltime' = 'alltime',
  limit: number = 50,
  city?: string,
  offset: number = 0,
): Promise<LeaderboardEntry[]> {
  if (isDemoMode()) return demoLeaderboard(city, { period: filter, limit, offset });
  const cacheKey = `cache:leaderboard:${filter}:${city ?? 'all'}:${limit}:${offset}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase.rpc('list_leaderboard', {
        p_period: filter,
        p_city: city ?? '',
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw error;

      return ((data ?? []) as LeaderboardRow[]).map((row) => ({
        rank: Number(row.rank),
        user: {
          id: row.user_id,
          display_name: row.display_name,
          ...(row.city ? { city: row.city } : {}),
        },
        best_score: Number(row.best_score),
        total_scans: Number(row.total_scans),
      }));
    },
    'Failed to fetch leaderboard',
  );
}

function mapDinerRow(row: ScopedDinerRow): LeaderboardEntry {
  return {
    rank: Number(row.rank),
    user: {
      id: row.user_id,
      display_name: row.display_name,
      ...(row.city ? { city: row.city } : {}),
      ...(row.country ? { country: row.country } : {}),
    },
    best_score: Number(row.best_score),
    total_scans: Number(row.total_scans),
  };
}

export async function fetchScopedDinerLeaderboard(options: {
  period?: LeaderboardPeriod;
  scope?: LeaderboardScope;
  limit?: number;
  offset?: number;
  country?: string | null;
  city?: string | null;
}): Promise<ScopedDinerLeaderboard> {
  const period = options.period ?? 'alltime';
  const scope = options.scope ?? 'global';
  const page = clampLeaderboardPage(options.limit, options.offset);
  const country = normalizeCountryCode(options.country) ?? '';
  const city = options.city?.trim() ?? '';
  if (isDemoMode()) {
    return demoScopedDinerLeaderboard({ period, scope, ...page, country, city });
  }
  const cacheKey = `cache:scoped-diners:${period}:${scope}:${country}:${city}:${page.limit}:${page.offset}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase.rpc('list_scoped_diner_leaderboard', {
        p_period: period,
        p_scope: scope,
        p_limit: page.limit,
        p_offset: page.offset,
        p_country: country,
        p_city: city,
      });
      if (error) throw error;
      const rows = (data ?? []) as ScopedDinerRow[];
      const viewerRank = rows.find((row) => row.viewer_rank != null)?.viewer_rank ?? null;
      return {
        entries: rows.filter((row) => row.user_id).map(mapDinerRow),
        viewerRank: viewerRank == null ? null : Number(viewerRank),
      };
    },
    'Failed to fetch leaderboard',
  );
}

export async function fetchScopedRestaurantLeaderboard(options: {
  period?: LeaderboardPeriod;
  scope?: LeaderboardScope;
  limit?: number;
  offset?: number;
  country?: string | null;
  city?: string | null;
}): Promise<RestaurantLeaderboardEntry[]> {
  const period = options.period ?? 'alltime';
  const scope = options.scope ?? 'global';
  const page = clampLeaderboardPage(options.limit, options.offset);
  const country = normalizeCountryCode(options.country) ?? '';
  const city = options.city?.trim() ?? '';
  if (isDemoMode()) {
    return demoScopedRestaurantLeaderboard({ period, scope, ...page, country, city });
  }
  const cacheKey = `cache:scoped-restaurants:${period}:${scope}:${country}:${city}:${page.limit}:${page.offset}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase.rpc('list_scoped_restaurant_leaderboard', {
        p_period: period,
        p_scope: scope,
        p_limit: page.limit,
        p_offset: page.offset,
        p_country: country,
        p_city: city,
      });
      if (error) throw error;
      return ((data ?? []) as ScopedRestaurantRow[]).map((row) => ({
        rank: Number(row.rank),
        restaurantKey: row.restaurant_key,
        cityKey: row.city_key,
        restaurantName: row.restaurant_name,
        city: row.city,
        country: row.country,
        score: Number(row.score),
        band: row.band,
        confidence: row.confidence,
        sampleCount: Number(row.sample_count),
      }));
    },
    'Failed to fetch restaurant leaderboard',
  );
}
