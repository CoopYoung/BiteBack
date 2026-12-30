import { supabase } from '@/lib/supabase';
import { CITY_MAX, RESTAURANT_NAME_MAX } from '@/lib/textLimits';
import { demoRestaurantReviews, isDemoMode } from '@/lib/demo';
import { RestaurantReview } from '@/types';
import { dropCached, withOfflineCache } from '@/lib/api/cache';
import { scoreLimitMessage } from '@/lib/scoreLimits';
import { assertAllowedUserText } from '@/lib/contentFilter';
import { applyNewestPage, pageLimit, type TimeIdCursor } from '@/lib/paging';
import {
  parseRating,
  restaurantKey,
  REVIEW_BODY_MAX,
  REVIEW_LIST_LIMIT,
  REVIEW_LIST_MAX,
  emptyReviewSummary,
  reviewSummaryFromRow,
  type ReviewSummary,
  type ReviewSummaryRow,
} from '@/lib/reviews';

export interface RestaurantReviewBundle {
  reviews: RestaurantReview[];
  summary: ReviewSummary;
  mine: RestaurantReview | null;
}

/**
 * Latest reviews for a restaurant, plus a rating summary from
 * get_restaurant_review_summary. Pass the last review as `cursor`
 * for the next page. The summary is the full restaurant, not the page.
 */
export async function fetchRestaurantReviews(
  restaurantName: string,
  userId?: string,
  options: { limit?: number; cursor?: TimeIdCursor | null; city?: string } = {},
): Promise<RestaurantReviewBundle> {
  const key = restaurantKey(restaurantName);
  if (!key) {
    throw new Error('Failed to fetch reviews: restaurant name is required');
  }
  const limit = pageLimit(options.limit, REVIEW_LIST_LIMIT, REVIEW_LIST_MAX);
  const cursor = options.cursor ?? null;
  if (isDemoMode()) {
    return demoRestaurantReviews(restaurantName, userId, { limit, cursor, city: options.city });
  }

  const cursorKey = cursor ? `${cursor.createdAt}:${cursor.id}` : 'start';
  const cacheKey = `cache:reviews:${userId ?? 'anon'}:${key}:${limit}:${cursorKey}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data: summaryRows, error: summaryError } = await supabase.rpc(
        'get_restaurant_review_summary',
        {
          p_restaurant: restaurantName,
          p_city: options.city ?? '',
        },
      );
      if (summaryError) throw summaryError;
      const summaryRow = Array.isArray(summaryRows)
        ? ((summaryRows[0] ?? null) as ReviewSummaryRow | null)
        : ((summaryRows ?? null) as ReviewSummaryRow | null);

      let reviewQuery = supabase.from('restaurant_reviews').select('*').eq('restaurant_key', key);
      const { data: reviewRows, error: reviewError } = await applyNewestPage(reviewQuery, limit, cursor);
      if (reviewError) throw reviewError;

      let mine: RestaurantReview | null = null;
      if (userId) {
        const { data, error } = await supabase
          .from('restaurant_reviews')
          .select('*')
          .eq('user_id', userId)
          .eq('restaurant_key', key)
          .maybeSingle();
        if (error) throw error;
        mine = (data as RestaurantReview | null) ?? null;
      }

      const payload: RestaurantReviewBundle = {
        reviews: (reviewRows ?? []) as RestaurantReview[],
        summary: reviewSummaryFromRow(summaryRow) ?? emptyReviewSummary(),
        mine,
      };
      return payload;
    },
    'Failed to fetch reviews',
  );
}

/**
 * Create or replace the signed-in user's review for a restaurant.
 */
export async function saveRestaurantReview(input: {
  userId: string;
  restaurantName: string;
  city?: string;
  rating: number;
  body: string;
  displayName: string;
  receiptId?: string;
}): Promise<RestaurantReview> {
  const key = restaurantKey(input.restaurantName);
  const rating = parseRating(input.rating);
  const body = input.body.trim();
  if (!key) {
    throw new Error('Failed to save review: restaurant name is required');
  }
  if (rating == null) {
    throw new Error('Failed to save review: rating must be 1 to 5');
  }
  if (body.length > REVIEW_BODY_MAX) {
    throw new Error('Failed to save review: review is too long');
  }
  assertAllowedUserText(body);
  assertAllowedUserText(input.restaurantName);

  try {
    const { data, error } = await supabase
      .from('restaurant_reviews')
      .upsert(
        {
          user_id: input.userId,
          restaurant_name: input.restaurantName.trim().slice(0, RESTAURANT_NAME_MAX),
          restaurant_key: key,
          city: (input.city?.trim() ?? '').slice(0, CITY_MAX),
          rating,
          body,
          display_name: '',
          receipt_id: input.receiptId ?? null,
        },
        { onConflict: 'user_id,restaurant_key' }
      )
      .select()
      .single();

    if (error) throw error;
    await dropCached(`cache:reviews:${input.userId}:${key}`);
    await dropCached(`cache:reviews:${input.userId}:${key}:${REVIEW_LIST_LIMIT}:start`);
    return data as RestaurantReview;
  } catch (error) {
    const limit = scoreLimitMessage(error);
    if (limit) throw new Error(limit);
    throw new Error(
      `Failed to save review: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Remove the signed-in user's review.
 */
export async function deleteRestaurantReview(
  reviewId: string,
  userId: string,
  restaurantName: string
): Promise<void> {
  try {
    const { error } = await supabase
      .from('restaurant_reviews')
      .delete()
      .eq('id', reviewId)
      .eq('user_id', userId);
    if (error) throw error;
    const key = restaurantKey(restaurantName);
    if (key) {
      await dropCached(`cache:reviews:${userId}:${key}`);
      await dropCached(`cache:reviews:${userId}:${key}:${REVIEW_LIST_LIMIT}:start`);
    }
  } catch (error) {
    throw new Error(
      `Failed to delete review: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
