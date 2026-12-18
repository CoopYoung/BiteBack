import { supabase } from '@/lib/supabase';
import { demoLeaderboard, isDemoMode } from '@/lib/demo';
import { LeaderboardEntry } from '@/types';
import { withOfflineCache } from '@/lib/api/cache';

interface LeaderboardRow {
  rank: number;
  user_id: string;
  display_name: string;
  city: string | null;
  best_score: number;
  total_scans: number;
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
      if (error) throw new Error(error.message);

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
