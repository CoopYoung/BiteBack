import { supabase } from '@/lib/supabase';
import { withOfflineCache } from '@/lib/api/cache';
import { runRead } from '@/lib/api/read';
import {
  demoFetchFriendsGoPicks,
  demoFetchOwnRestaurantVerdict,
  demoFetchRestaurantVerdictTally,
  demoSaveRestaurantVerdict,
  isDemoMode,
} from '@/lib/demo';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { scoreLimitMessage } from '@/lib/scoreLimits';
import { assertAllowedUserText } from '@/lib/contentFilter';
import {
  emptyVerdictTally,
  isVerdictKind,
  verdictNote,
  verdictTallyFromRow,
  type FriendsGoPick,
  type RestaurantVerdict,
  type VerdictKind,
  type VerdictTally,
} from '@/lib/verdicts';

const VERDICT_COLUMNS =
  'id, user_id, receipt_id, verdict, caption, restaurant_key, city_key, restaurant_name, city, hidden_at, created_at, updated_at';

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return String(error);
}

function asVerdict(row: unknown): RestaurantVerdict | null {
  if (!row || typeof row !== 'object') return null;
  const value = row as Record<string, unknown>;
  if (!isVerdictKind(value.verdict) || typeof value.id !== 'string') return null;
  return {
    id: value.id,
    user_id: String(value.user_id ?? ''),
    receipt_id: typeof value.receipt_id === 'string' ? value.receipt_id : null,
    verdict: value.verdict,
    caption: typeof value.caption === 'string' ? value.caption : null,
    restaurant_key: typeof value.restaurant_key === 'string' ? value.restaurant_key : '',
    city_key: typeof value.city_key === 'string' ? value.city_key : '',
    restaurant_name: typeof value.restaurant_name === 'string' ? value.restaurant_name : '',
    city: typeof value.city === 'string' ? value.city : '',
    hidden_at: typeof value.hidden_at === 'string' ? value.hidden_at : null,
    created_at: typeof value.created_at === 'string' ? value.created_at : '',
    updated_at: typeof value.updated_at === 'string' ? value.updated_at : null,
  };
}

/** The signed-in diner's active verdict for one restaurant and city. */
export async function fetchOwnRestaurantVerdict(
  userId: string,
  restaurantName: string,
  city?: string | null,
): Promise<RestaurantVerdict | null> {
  if (!userId || restaurantKey(restaurantName).length < 2) return null;
  if (isDemoMode()) return demoFetchOwnRestaurantVerdict(userId, restaurantName, city);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('posts')
        .select(VERDICT_COLUMNS)
        .eq('user_id', userId)
        .eq('restaurant_key', restaurantKey(restaurantName))
        .eq('city_key', cityKey(city))
        .not('verdict', 'is', null)
        .maybeSingle();
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return asVerdict(data);
  } catch (error) {
    throw new Error(
      `Failed to fetch verdict: ${errorMessage(error)}`,
    );
  }
}

/** Create or edit the diner's one verdict for this restaurant. Keys come from the server. */
export async function saveRestaurantVerdict(input: {
  userId: string;
  verdict: VerdictKind;
  note?: string | null;
  receiptId?: string | null;
  restaurantName?: string | null;
  city?: string | null;
}): Promise<RestaurantVerdict> {
  if (!isVerdictKind(input.verdict)) {
    throw new Error('Failed to save verdict: pick Go or Avoid');
  }
  const note = verdictNote(input.note);
  assertAllowedUserText(note);
  if (isDemoMode()) {
    return demoSaveRestaurantVerdict({ ...input, note });
  }
  try {
    const restaurantName = (input.restaurantName ?? '').trim();
    const city = (input.city ?? '').trim();
    let existing: RestaurantVerdict | null = null;
    if (input.receiptId) {
      const { data, error } = await runRead(async () => {
        const result = await supabase
          .from('posts')
          .select(VERDICT_COLUMNS)
          .eq('user_id', input.userId)
          .eq('receipt_id', input.receiptId)
          .not('verdict', 'is', null)
          .maybeSingle();
        if (result.error) throw result.error;
        return result;
      });
      if (error) throw error;
      existing = asVerdict(data);
    }
    if (!existing && restaurantName) {
      existing = await fetchOwnRestaurantVerdict(input.userId, restaurantName, city);
    }

    if (existing) {
      const { data, error } = await supabase
        .from('posts')
        .update({ verdict: input.verdict, caption: note })
        .eq('id', existing.id)
        .eq('user_id', input.userId)
        .select(VERDICT_COLUMNS)
        .single();
      if (error) throw error;
      const saved = asVerdict(data);
      if (!saved) throw new Error('verdict not saved');
      return saved;
    }

    const { data, error } = await supabase
      .from('posts')
      .insert({
        user_id: input.userId,
        receipt_id: input.receiptId ?? null,
        verdict: input.verdict,
        caption: note,
        restaurant_name: restaurantName || null,
        city: city || null,
      })
      .select(VERDICT_COLUMNS)
      .single();
    if (error) throw error;
    const saved = asVerdict(data);
    if (!saved) throw new Error('verdict not saved');
    return saved;
  } catch (error) {
    const limit = scoreLimitMessage(error);
    if (limit) throw new Error(limit);
    throw new Error(
      `Failed to save verdict: ${errorMessage(error)}`,
    );
  }
}

/** Go vs Avoid counts for a restaurant. Hidden and blocked authors are excluded. */
export async function fetchRestaurantVerdictTally(
  restaurantName: string,
  city?: string | null,
): Promise<VerdictTally> {
  if (restaurantKey(restaurantName).length < 2) return emptyVerdictTally();
  if (isDemoMode()) return demoFetchRestaurantVerdictTally(restaurantName, city);
  return withOfflineCache(
    `cache:verdict-tally:${restaurantKey(restaurantName)}:${cityKey(city) || 'all'}`,
    async () => {
      const { data, error } = await supabase.rpc('get_restaurant_verdict_tally', {
        p_restaurant: restaurantName,
        p_city: city ?? '',
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row ? verdictTallyFromRow(row as Record<string, unknown>) : emptyVerdictTally();
    },
    'Failed to fetch verdict tally',
    { skipUnreadableCache: true },
  );
}

/** Restaurants that people the diner follows marked Go in this city recently. */
export async function fetchFriendsGoPicks(
  city?: string | null,
  options: { limit?: number; offset?: number } = {},
): Promise<FriendsGoPick[]> {
  if (isDemoMode()) return demoFetchFriendsGoPicks(city);
  const limit = options.limit ?? 20;
  const offset = options.offset ?? 0;
  return withOfflineCache(
    `cache:friends-picks:${cityKey(city) || 'all'}:${limit}:${offset}`,
    async () => {
      const { data, error } = await supabase.rpc('list_friends_go_picks', {
        p_city: city ?? '',
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw error;
      return ((data ?? []) as Array<Record<string, unknown>>)
        .map((row) => ({
          restaurantKey: typeof row.restaurant_key === 'string' ? row.restaurant_key : '',
          cityKey: typeof row.city_key === 'string' ? row.city_key : '',
          restaurantName:
            typeof row.restaurant_name === 'string' && row.restaurant_name
              ? row.restaurant_name
              : String(row.restaurant_key ?? ''),
          city: typeof row.city === 'string' ? row.city : '',
          goCount: Math.max(0, Math.floor(Number(row.go_count) || 0)),
          latestAt: typeof row.latest_at === 'string' ? row.latest_at : '',
        }))
        .filter((row) => row.restaurantKey);
    },
    'Failed to fetch friends picks',
    { skipUnreadableCache: true },
  );
}

export type { FriendsGoPick, RestaurantVerdict, VerdictKind, VerdictTally };
