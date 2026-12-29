import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import {
  demoFetchItemRatingSummaries,
  demoFetchReceiptRatings,
  demoFetchRestaurantRatingSummary,
  demoSaveMealRating,
  isDemoMode,
} from '@/lib/demo';
import { scoreLimitMessage } from '@/lib/scoreLimits';
import {
  emptyRatingSummary,
  hasRatingDimension,
  itemRatingSummaryFromRow,
  MEAL_RATING_NOTE_MAX,
  parseDimension,
  parseNote,
  ratingSummaryFromRow,
  type ItemRatingSummary,
  type MealRating,
  type MealRatingInput,
  type RatingSummary,
  type RatingSummaryRow,
} from '@/lib/ratings';

const RATING_COLUMNS =
  'id, user_id, receipt_id, line_item_id, restaurant_key, city_key, item_key, taste, quality, portion, would_order_again, note, created_at, updated_at';

function asRating(row: unknown): MealRating {
  return row as MealRating;
}

function normalizeInput(input: MealRatingInput): {
  taste: number | null;
  quality: number | null;
  portion: number | null;
  would_order_again: boolean | null;
  note: string | null;
} {
  const taste = parseDimension(input.taste);
  const quality = parseDimension(input.quality);
  const portion = parseDimension(input.portion);
  if (!hasRatingDimension({ taste, quality, portion })) {
    throw new Error('Failed to save rating: rate taste, quality, or portion');
  }
  const note = parseNote(input.note);
  if (note && note.length > MEAL_RATING_NOTE_MAX) {
    throw new Error('Failed to save rating: note is too long');
  }
  return {
    taste,
    quality,
    portion,
    would_order_again:
      typeof input.wouldOrderAgain === 'boolean' ? input.wouldOrderAgain : null,
    note,
  };
}

/** The signed-in diner's ratings for one of their saved receipts. */
export async function fetchReceiptRatings(receiptId: string, userId: string): Promise<MealRating[]> {
  if (!receiptId || !userId) {
    throw new Error('Failed to fetch ratings: receipt is required');
  }
  if (isDemoMode()) return demoFetchReceiptRatings(receiptId, userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('meal_ratings')
        .select(RATING_COLUMNS)
        .eq('receipt_id', receiptId)
        .eq('user_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as MealRating[]).map(asRating);
  } catch (error) {
    throw new Error(
      `Failed to fetch ratings: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Create or replace one rating. Keys come from the receipt trigger.
 * Writes are not retried.
 */
export async function saveMealRating(input: {
  userId: string;
  receiptId: string;
  lineItemId?: string | null;
  taste?: number | null;
  quality?: number | null;
  portion?: number | null;
  wouldOrderAgain?: boolean | null;
  note?: string | null;
}): Promise<MealRating> {
  const payload = normalizeInput(input);
  if (isDemoMode()) {
    return demoSaveMealRating({
      userId: input.userId,
      receiptId: input.receiptId,
      lineItemId: input.lineItemId ?? null,
      ...payload,
    });
  }

  try {
    const existing = await runRead(async () => {
      let existingQuery = supabase
        .from('meal_ratings')
        .select('id')
        .eq('user_id', input.userId)
        .eq('receipt_id', input.receiptId);
      existingQuery = input.lineItemId
        ? existingQuery.eq('line_item_id', input.lineItemId)
        : existingQuery.is('line_item_id', null);
      const result = await existingQuery.maybeSingle();
      if (result.error) throw result.error;
      return result;
    });

    if (existing.data?.id) {
      const { data, error } = await supabase
        .from('meal_ratings')
        .update(payload)
        .eq('id', existing.data.id)
        .eq('user_id', input.userId)
        .select(RATING_COLUMNS)
        .single();
      if (error) throw error;
      return asRating(data);
    }

    const { data, error } = await supabase
      .from('meal_ratings')
      .insert({
        user_id: input.userId,
        receipt_id: input.receiptId,
        line_item_id: input.lineItemId ?? null,
        ...payload,
      })
      .select(RATING_COLUMNS)
      .single();
    if (error) throw error;
    return asRating(data);
  } catch (error) {
    const limit = scoreLimitMessage(error);
    if (limit) throw new Error(limit);
    throw new Error(
      `Failed to save rating: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchRestaurantRatingSummary(
  restaurantName: string,
  city?: string,
): Promise<RatingSummary> {
  if (isDemoMode()) return demoFetchRestaurantRatingSummary(restaurantName, city);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('get_restaurant_rating_summary', {
        p_restaurant: restaurantName,
        p_city: city ?? '',
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    const row = Array.isArray(data)
      ? ((data[0] ?? null) as RatingSummaryRow | null)
      : ((data ?? null) as RatingSummaryRow | null);
    return ratingSummaryFromRow(row);
  } catch (error) {
    throw new Error(
      `Failed to fetch restaurant ratings: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function fetchItemRatingSummaries(
  restaurantName: string,
  city?: string,
): Promise<ItemRatingSummary[]> {
  if (isDemoMode()) return demoFetchItemRatingSummaries(restaurantName, city);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('get_item_rating_summaries', {
        p_restaurant: restaurantName,
        p_city: city ?? '',
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as RatingSummaryRow[])
      .map(itemRatingSummaryFromRow)
      .filter((row): row is ItemRatingSummary => row != null);
  } catch (error) {
    throw new Error(
      `Failed to fetch item ratings: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export { emptyRatingSummary };
export type { ItemRatingSummary, MealRating, RatingSummary };
