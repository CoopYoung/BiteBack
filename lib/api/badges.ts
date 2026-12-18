import { supabase } from '@/lib/supabase';
import { demoUserBadges, isDemoMode } from '@/lib/demo';
import { Badge } from '@/types';
import { withOfflineCache } from '@/lib/api/cache';

/**
 * Fetch all badges with earned status for a user.
 */
export async function fetchUserBadges(userId: string): Promise<Badge[]> {
  if (isDemoMode()) return demoUserBadges();
  const cacheKey = `cache:badges:${userId}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data: userBadges, error: badgesError } = await supabase
        .from('user_badges')
        .select('badge_id, earned_at')
        .eq('user_id', userId);

      if (badgesError) throw badgesError;

      const { data: allBadges, error: allBadgesError } = await supabase
        .from('badges')
        .select('*');

      if (allBadgesError) throw allBadgesError;

      const earnedIds = new Set((userBadges ?? []).map((badge) => badge.badge_id));
      return (allBadges ?? []).map((badge) => ({
        ...badge,
        earned: earnedIds.has(badge.id),
      })) as Badge[];
    },
    'Failed to fetch badges',
  );
}
