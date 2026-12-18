import { supabase } from '@/lib/supabase';
import { isDemoMode } from '@/lib/demo';
import { RestaurantReview } from '@/types';
import { dropCached, withOfflineCache } from '@/lib/api/cache';
import {
  parseRating,
  restaurantKey,
  REVIEW_BODY_MAX,
  REVIEW_LIST_LIMIT,
  REVIEW_SUMMARY_LIMIT,
  summarizeReviews,
  type ReviewSummary,
} from '@/lib/reviews';

export interface RestaurantReviewBundle {
  reviews: RestaurantReview[];
  summary: ReviewSummary;
  mine: RestaurantReview | null;
}

/**
 * Latest reviews for a restaurant, plus a rating summary.
 * The summary uses up to 500 recent ratings. The list shows 20.
 */
export async function fetchRestaurantReviews(
  restaurantName: string,
  userId?: string
): Promise<RestaurantReviewBundle> {
  const key = restaurantKey(restaurantName);
  if (!key) {
    throw new Error('Failed to fetch reviews: restaurant name is required');
  }
  if (isDemoMode()) {
    return { reviews: [], summary: summarizeReviews([], false), mine: null };
  }

  const cacheKey = `cache:reviews:${userId ?? 'anon'}:${key}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data: ratingRows, error: ratingError } = await supabase
        .from('restaurant_reviews')
        .select('rating')
        .eq('restaurant_key', key)
        .order('created_at', { ascending: false })
        .limit(REVIEW_SUMMARY_LIMIT);

      if (ratingError) throw ratingError;

      const { data: reviewRows, error: reviewError } = await supabase
        .from('restaurant_reviews')
        .select('*')
        .eq('restaurant_key', key)
        .order('created_at', { ascending: false })
        .limit(REVIEW_LIST_LIMIT);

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

      const ratings = ((ratingRows ?? []) as Array<{ rating: unknown }>).flatMap((row) => {
        const rating = typeof row.rating === 'number' ? row.rating : Number(row.rating);
        return Number.isFinite(rating) ? [rating] : [];
      });

      const payload: RestaurantReviewBundle = {
        reviews: (reviewRows ?? []) as RestaurantReview[],
        summary: summarizeReviews(ratings, ratings.length >= REVIEW_SUMMARY_LIMIT),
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

  try {
    const { data, error } = await supabase
      .from('restaurant_reviews')
      .upsert(
        {
          user_id: input.userId,
          restaurant_name: input.restaurantName.trim(),
          restaurant_key: key,
          city: input.city?.trim() ?? '',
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
    return data as RestaurantReview;
  } catch (error) {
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
    if (key) await dropCached(`cache:reviews:${userId}:${key}`);
  } catch (error) {
    throw new Error(
      `Failed to delete review: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
