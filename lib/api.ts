import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { Receipt, Badge, LeaderboardEntry, User, LineItem, ItemMedian, Post, UserDataExport, RestaurantReview, ItemTag, ItemTagVote, ItemTagTally } from '@/types';
import { getReceiptImageUrl, removeUserReceiptImages } from '@/lib/receiptImageStore';
import { calculateValueScore, fuzzyMatch } from '@/lib/utils';
import {
  isDemoMode,
  demoRecentReceipts,
  demoLeaderboard,
  demoUserBadges,
  demoSaveReceipt,
  demoUpdateProfile,
  demoFetchReceipt,
  demoFetchLineItems,
  demoFetchItemMedian,
  demoCreatePost,
  demoRecentPosts,
  demoExport,
  demoDeleteAccount,
  demoDeleteReceipt,
  demoReplaceLineItems,
} from '@/lib/demo';
import { toRestaurantSpot, type RestaurantSpot, type RestaurantSpotRow } from '@/lib/restaurants';
import { bestMeals, SHARE_CARD_MEAL_LIMIT, type ShareMeal } from '@/lib/shareCard';
import {
  parseRating,
  restaurantKey,
  REVIEW_BODY_MAX,
  REVIEW_LIST_LIMIT,
  REVIEW_SUMMARY_LIMIT,
  summarizeReviews,
  type ReviewSummary,
} from '@/lib/reviews';
import { isValidTag, normalizeTag, type TagVoteValue } from '@/lib/tags';
import {
  priceHistorySince,
  toFiniteNumber,
  type MedianBaseline,
  type PriceHistoryPoint,
} from '@/lib/prices';

// ── Supabase Query Functions ───────────────────────────────────────

/**
 * Fetch a user's most recent receipts.
 */
export async function fetchRecentReceipts(
  userId: string,
  limit: number = 5
): Promise<Receipt[]> {
  if (isDemoMode()) return demoRecentReceipts(userId, limit);
  const cacheKey = `cache:receipts:${userId}`;
  try {
    const { data, error } = await supabase
      .from('receipts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    const receipts = (data ?? []) as Receipt[];
    await AsyncStorage.setItem(cacheKey, JSON.stringify(receipts)).catch(() => {});
    return receipts;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as Receipt[];
    throw new Error(
      `Failed to fetch receipts: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Aggregate restaurant locations and best scores.
 * Coordinates are optional. Missing lat/lng stays null so the list can
 * still show the restaurant without a map pin.
 */
export async function fetchRestaurantSpots(): Promise<RestaurantSpot[]> {
  const cacheKey = 'cache:restaurant-spots';
  try {
    const { data, error } = await supabase.rpc('list_restaurant_spots');
    if (error) throw error;
    const spots = ((data ?? []) as RestaurantSpotRow[]).map(toRestaurantSpot);
    await AsyncStorage.setItem(cacheKey, JSON.stringify(spots)).catch(() => {});
    return spots;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) {
      try {
        return JSON.parse(cached) as RestaurantSpot[];
      } catch {
        // Unreadable cache. Surface the original failure.
      }
    }
    throw new Error(
      `Failed to fetch restaurant spots: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * The signed-in user's highest calories-per-dollar meals for the share card.
 */
export async function fetchBestMeals(userId: string): Promise<ShareMeal[]> {
  const cacheKey = `cache:best-meals:${userId}`;
  try {
    const { data, error } = await supabase
      .from('receipts')
      .select('*')
      .eq('user_id', userId)
      .gt('total', 0)
      .order('calories_per_dollar', { ascending: false })
      .limit(20);

    if (error) throw error;
    const meals = bestMeals((data ?? []) as Receipt[], SHARE_CARD_MEAL_LIMIT);
    await AsyncStorage.setItem(cacheKey, JSON.stringify(meals)).catch(() => {});
    return meals;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) {
      try {
        return JSON.parse(cached) as ShareMeal[];
      } catch {
        // The cache is unreadable. Surface the original failure.
      }
    }
    throw new Error(
      `Failed to fetch best meals: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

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
  try {
    const { data, error } = await supabase.rpc('list_leaderboard', {
      p_period: filter,
      p_city: city ?? '',
      p_limit: limit,
      p_offset: offset,
    });
    if (error) throw new Error(error.message);

    const entries = ((data ?? []) as LeaderboardRow[]).map((row) => ({
      rank: Number(row.rank),
      user: {
        id: row.user_id,
        display_name: row.display_name,
        ...(row.city ? { city: row.city } : {}),
      },
      best_score: Number(row.best_score),
      total_scans: Number(row.total_scans),
    }));
    await AsyncStorage.setItem(cacheKey, JSON.stringify(entries)).catch(() => {});
    return entries;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as LeaderboardEntry[];
    throw new Error(
      `Failed to fetch leaderboard: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Fetch all badges with earned status for a user.
 */
export async function fetchUserBadges(userId: string): Promise<Badge[]> {
  if (isDemoMode()) return demoUserBadges();
  const cacheKey = `cache:badges:${userId}`;
  try {
    const { data: userBadges, error: badgesError } = await supabase
      .from('user_badges')
      .select('badge_id, earned_at')
      .eq('user_id', userId);

    if (badgesError) throw badgesError;

    const { data: allBadges, error: allBadgesError } = await supabase
      .from('badges')
      .select('*');

    if (allBadgesError) throw allBadgesError;

    const earnedIds = new Set((userBadges ?? []).map((b) => b.badge_id));
    const badges = (allBadges ?? []).map((badge) => ({
      ...badge,
      earned: earnedIds.has(badge.id),
    })) as Badge[];
    await AsyncStorage.setItem(cacheKey, JSON.stringify(badges)).catch(() => {});
    return badges;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as Badge[];
    throw new Error(
      `Failed to fetch badges: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Save a receipt. total_scans and best_value_score are derived by
 * recalculate_user_stats from receipts with total > 0, so each receipt
 * counts once. Writing those columns here ran after the trigger and
 * incremented the same receipt again.
 */
export async function saveReceipt(
  receiptId: string,
  userId: string,
  params: {
    restaurantName: string;
    subtotal: number;
    total: number;
    totalCalories: number;
    locationCity?: string;
  }
): Promise<Receipt> {
  if (isDemoMode()) return demoSaveReceipt(receiptId, userId, params);
  try {
    if (!userId) {
      throw new Error('missing user');
    }

    const { restaurantName, subtotal, total, totalCalories, locationCity } = params;
    const tax = Math.max(0, total - subtotal);
    const valueScore = calculateValueScore(totalCalories, total);

    const { data, error } = await supabase
      .from('receipts')
      .update({
        restaurant_name: restaurantName.trim(),
        subtotal,
        tax,
        total,
        total_calories: totalCalories,
        calories_per_dollar: parseFloat(valueScore.toFixed(2)),
        value_score: Math.round(valueScore),
        ...(locationCity ? { location_city: locationCity } : {}),
      })
      .eq('id', receiptId)
      .select()
      .single();

    if (error) throw error;
    return data as Receipt;
  } catch (error) {
    throw new Error(
      `Failed to save receipt: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

interface ReceiptDraftModule {
  createDraftReceipt: (userId: string, imageUri?: string, ocrText?: string) => Promise<string>;
  deleteReceipt: (receiptId: string) => Promise<void>;
}

interface ReceiptStorageModule {
  uploadReceiptImage: (userId: string, receiptId: string, localUri: string) => Promise<string>;
}

function loadReceiptDraft(): ReceiptDraftModule {
  // Loaded on use so integration tests of other API calls do not pull in
  // expo-file-system. Jest cannot eval dynamic import() here.
  return require('@/lib/services/receipt') as ReceiptDraftModule;
}

function loadReceiptStorage(): ReceiptStorageModule {
  return require('@/lib/services/storage') as ReceiptStorageModule;
}

/**
 * Create a draft receipt and store its photo in the private bucket.
 * A failed upload still returns the draft so the scan flow can continue.
 */
export async function storeReceiptPhoto(
  userId: string,
  localUri: string
): Promise<{ receiptId: string; imagePath: string | null }> {
  try {
    const receiptId = await loadReceiptDraft().createDraftReceipt(userId, localUri);
    try {
      const imagePath = await loadReceiptStorage().uploadReceiptImage(userId, receiptId, localUri);
      return { receiptId, imagePath };
    } catch {
      return { receiptId, imagePath: null };
    }
  } catch (error) {
    throw new Error(
      `Failed to store receipt photo: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Delete one of the signed-in user's receipts and its private photo.
 * Screens use this for an unfinished draft and for a saved receipt.
 * The storage object is removed before the row.
 */
export async function deleteOwnReceipt(receiptId: string): Promise<void> {
  if (isDemoMode()) {
    demoDeleteReceipt(receiptId);
    return;
  }
  try {
    await loadReceiptDraft().deleteReceipt(receiptId);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Failed to delete receipt')) {
      throw error;
    }
    throw new Error(
      `Failed to delete receipt: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export interface ReceiptLineItemInput {
  item_name: string;
  price: number;
  quantity: number;
  calories?: number | null;
}

/**
 * Replace a saved receipt's line items in one transaction.
 * A failed call leaves the previous items in place, so the screen can retry.
 */
export async function replaceReceiptLineItems(
  receiptId: string,
  items: ReceiptLineItemInput[]
): Promise<LineItem[]> {
  const nutrition = await batchGetNutrition(items.map((item) => item.item_name));
  const rows = items.map((item) => {
    const match = nutrition.get(item.item_name);
    return {
      item_name: item.item_name,
      price: item.price,
      quantity: item.quantity,
      calories: item.calories ?? (match ? match.calories * item.quantity : null),
      protein_g: match?.protein ?? null,
      carbs_g: match?.carbs ?? null,
      fat_g: match?.fat ?? null,
      matched_confidence: match ? 0.7 : null,
    };
  });

  if (isDemoMode()) {
    return demoReplaceLineItems(
      receiptId,
      rows.map((row) => ({ ...row, receipt_id: receiptId }))
    );
  }

  try {
    const { data, error } = await supabase.rpc('replace_receipt_line_items', {
      p_receipt_id: receiptId,
      p_items: rows,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as LineItem[];
  } catch (error) {
    throw new Error(
      `Failed to save line items: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Try the photo upload again for a draft that already exists. */
export async function retryReceiptPhoto(
  userId: string,
  receiptId: string,
  localUri: string
): Promise<string> {
  try {
    return await loadReceiptStorage().uploadReceiptImage(userId, receiptId, localUri);
  } catch (error) {
    throw new Error(
      `Failed to store receipt photo: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Signed URL for a private receipt photo. Screens call this, not storage. */
export async function resolveReceiptImageUrl(imagePath: string): Promise<string> {
  try {
    return await getReceiptImageUrl(imagePath);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Failed to load receipt photo')) {
      throw error;
    }
    throw new Error(
      `Failed to load receipt photo: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Update a user's profile fields (display_name, city).
 */
export async function updateUserProfile(
  userId: string,
  updates: { display_name?: string; city?: string }
): Promise<User> {
  if (isDemoMode()) return demoUpdateProfile(userId, updates);
  try {
    const { data, error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', userId)
      .select()
      .single();

    if (error) throw error;
    return data as User;
  } catch (error) {
    throw new Error(
      `Failed to update profile: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Fetch a single receipt by ID.
 */
export async function fetchReceipt(receiptId: string): Promise<Receipt> {
  if (isDemoMode()) return demoFetchReceipt(receiptId);
  try {
    const { data, error } = await supabase
      .from('receipts')
      .select('*')
      .eq('id', receiptId)
      .single();

    if (error) throw error;
    return data as Receipt;
  } catch (error) {
    throw new Error(
      `Failed to fetch receipt: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Line items saved on a receipt. Used by the results screen.
 */
export async function fetchLineItems(receiptId: string): Promise<LineItem[]> {
  if (isDemoMode()) return demoFetchLineItems(receiptId);
  try {
    const { data, error } = await supabase
      .from('line_items')
      .select('*')
      .eq('receipt_id', receiptId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return (data ?? []) as LineItem[];
  } catch (error) {
    throw new Error(
      `Failed to fetch line items: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Crowdsourced typical price for an item at a restaurant and city.
 * Returns null when nobody has logged that item yet.
 */
export async function fetchItemMedian(
  itemName: string,
  restaurantName?: string,
  city?: string
): Promise<ItemMedian | null> {
  if (isDemoMode()) return demoFetchItemMedian(itemName, restaurantName, city);
  try {
    let query = supabase
      .from('item_medians')
      .select('*')
      .eq('item_name', itemName.toLowerCase().trim());

    if (restaurantName?.trim()) {
      query = query.eq('restaurant_name', restaurantName.trim());
    }
    if (city?.trim()) {
      query = query.eq('city', city.trim());
    }

    const { data, error } = await query.limit(1);
    if (error) throw error;
    const row = ((data ?? []) as ItemMedian[])[0];
    return row ?? null;
  } catch (error) {
    throw new Error(
      `Failed to fetch item median: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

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

  const cacheKey = `cache:reviews:${userId ?? 'anon'}:${key}`;
  try {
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
    await AsyncStorage.setItem(cacheKey, JSON.stringify(payload)).catch(() => {});
    return payload;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as RestaurantReviewBundle;
    throw new Error(
      `Failed to fetch reviews: ${error instanceof Error ? error.message : String(error)}`
    );
  }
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
    await AsyncStorage.removeItem(`cache:reviews:${input.userId}:${key}`).catch(() => {});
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
    if (key) await AsyncStorage.removeItem(`cache:reviews:${userId}:${key}`).catch(() => {});
  } catch (error) {
    throw new Error(
      `Failed to delete review: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export interface ItemTagContext {
  tags: ItemTag[];
  tallies: ItemTagTally[];
  votes: ItemTagVote[];
}

/**
 * Tags on the receipt's line items, the crowd tally for those dishes,
 * and the signed-in user's votes.
 */
export async function fetchItemTagContext(
  restaurantName: string,
  lineItems: Array<{ id: string; itemName: string }>,
  userId?: string
): Promise<ItemTagContext> {
  const ids = lineItems.map((item) => item.id).filter((id) => id.length > 0);
  if (ids.length === 0) {
    return { tags: [], tallies: [], votes: [] };
  }

  const itemNames = [...new Set(lineItems.map((item) => normalizeTag(item.itemName)).filter(Boolean))];
  const restaurant = normalizeTag(restaurantName);
  const cacheKey = `cache:item-tags:${userId ?? 'anon'}:${restaurant}:${[...ids].sort().join(',')}`;

  try {
    const { data: tagRows, error: tagError } = await supabase
      .from('item_tags')
      .select('*')
      .in('line_item_id', ids);
    if (tagError) throw tagError;

    const tags = (tagRows ?? []) as ItemTag[];

    let tallies: ItemTagTally[] = [];
    if (itemNames.length > 0) {
      const { data, error } = await supabase
        .from('item_tag_tallies')
        .select('*')
        .eq('restaurant_name', restaurant)
        .in('item_name', itemNames);
      if (error) throw error;
      tallies = (data ?? []) as ItemTagTally[];
    }

    let votes: ItemTagVote[] = [];
    if (userId && itemNames.length > 0) {
      const { data, error } = await supabase
        .from('item_tag_votes')
        .select('*')
        .eq('user_id', userId)
        .eq('restaurant_name', restaurant)
        .in('item_name', itemNames);
      if (error) throw error;
      votes = (data ?? []) as ItemTagVote[];
    }

    const payload = { tags, tallies, votes };
    await AsyncStorage.setItem(cacheKey, JSON.stringify(payload)).catch(() => {});
    return payload;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as ItemTagContext;
    throw new Error(
      `Failed to fetch item tags: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Add a tag on the diner's own line item. A repeat insert returns the existing row.
 */
export async function createItemTag(lineItemId: string, tag: string): Promise<ItemTag> {
  const normalized = normalizeTag(tag);
  if (!isValidTag(normalized)) {
    throw new Error('Failed to add tag: use 1 to 24 characters');
  }

  try {
    const { data, error } = await supabase
      .from('item_tags')
      .insert({
        line_item_id: lineItemId,
        tag: normalized,
        up_votes: 0,
        down_votes: 0,
      })
      .select()
      .single();

    if (!error) return data as ItemTag;

    const { data: existing, error: existingError } = await supabase
      .from('item_tags')
      .select('*')
      .eq('line_item_id', lineItemId)
      .eq('tag', normalized)
      .maybeSingle();

    if (existingError) throw existingError;
    if (!existing) throw error;
    return existing as ItemTag;
  } catch (error) {
    throw new Error(
      `Failed to add tag: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Set, change, or clear the signed-in user's vote for a dish at a restaurant.
 * One row per diner, dish, and tag. Zero deletes it. The tally trigger
 * counts distinct diners after locking the tally row.
 */
export async function setItemTagVote(input: {
  userId: string;
  restaurantName: string;
  itemName: string;
  tag: string;
  vote: TagVoteValue;
}): Promise<void> {
  const itemName = normalizeTag(input.itemName);
  const restaurantName = normalizeTag(input.restaurantName);
  const tag = normalizeTag(input.tag);
  if (!itemName || !isValidTag(tag)) {
    throw new Error('Failed to save tag vote: use 1 to 24 characters');
  }

  try {
    if (input.vote === 0) {
      const { error } = await supabase
        .from('item_tag_votes')
        .delete()
        .eq('user_id', input.userId)
        .eq('restaurant_name', restaurantName)
        .eq('item_name', itemName)
        .eq('tag', tag);
      if (error) throw error;
      return;
    }

    const { error } = await supabase.from('item_tag_votes').upsert(
      {
        user_id: input.userId,
        restaurant_name: restaurantName,
        item_name: itemName,
        tag,
        vote: input.vote,
      },
      { onConflict: 'user_id,item_name,restaurant_name,tag' }
    );
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to save tag vote: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}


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
  const restaurant = restaurantName.trim();
  if (!restaurant) {
    throw new Error('Failed to fetch price trends: restaurant name is required');
  }

  const cacheKey = `cache:price-outlook:${restaurant}:${city?.trim() ?? ''}`;
  try {
    let historyQuery = supabase
      .from('item_price_history')
      .select('item_name, week_start, average_price, sample_count')
      .eq('restaurant_name', restaurant);

    if (city?.trim()) {
      historyQuery = historyQuery.in('city', [city.trim(), '']);
    }

    const { data: historyRows, error: historyError } = await historyQuery
      .gte('week_start', priceHistorySince())
      .order('week_start', { ascending: false })
      .limit(1000);

    if (historyError) throw historyError;

    let medianQuery = supabase
      .from('item_medians')
      .select('item_name, average_price, median_price, sample_count')
      .eq('restaurant_name', restaurant);

    if (city?.trim()) {
      medianQuery = medianQuery.in('city', [city.trim(), '']);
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

    const payload = { history, medians };
    await AsyncStorage.setItem(cacheKey, JSON.stringify(payload)).catch(() => {});
    return payload;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as PriceOutlookData;
    throw new Error(
      `Failed to fetch price trends: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Publish a score so share-count badges can be awarded.
 */
export async function createPost(
  userId: string,
  params: { receiptId?: string; caption: string; imageUrl?: string }
): Promise<Post> {
  if (isDemoMode()) return demoCreatePost(userId, params);
  try {
    const { data, error } = await supabase
      .from('posts')
      .insert({
        user_id: userId,
        receipt_id: params.receiptId ?? null,
        caption: params.caption,
        image_url: params.imageUrl ?? null,
      })
      .select()
      .single();

    if (error) throw error;
    return data as Post;
  } catch (error) {
    throw new Error(
      `Failed to create post: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Recent community posts. Falls back to the AsyncStorage cache.
 */
export async function fetchRecentPosts(limit: number = 20): Promise<Post[]> {
  if (isDemoMode()) return demoRecentPosts(limit);
  const cacheKey = `cache:posts:${limit}`;
  try {
    const { data, error } = await supabase
      .from('posts')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    const posts = (data ?? []) as Post[];
    await AsyncStorage.setItem(cacheKey, JSON.stringify(posts)).catch(() => {});
    return posts;
  } catch (error) {
    const cached = await AsyncStorage.getItem(cacheKey).catch(() => null);
    if (cached) return JSON.parse(cached) as Post[];
    throw new Error(
      `Failed to fetch posts: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * JSON export of the signed-in user's rows for a GDPR/CCPA request.
 */
export async function exportUserData(userId: string): Promise<UserDataExport> {
  if (isDemoMode()) return demoExport(userId);
  try {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single();
    if (userError) throw userError;

    const { data: receipts, error: receiptError } = await supabase
      .from('receipts')
      .select('*')
      .eq('user_id', userId);
    if (receiptError) throw receiptError;

    const receiptRows = (receipts ?? []) as Receipt[];
    let lineItems: LineItem[] = [];
    if (receiptRows.length > 0) {
      const { data, error } = await supabase
        .from('line_items')
        .select('*')
        .in(
          'receipt_id',
          receiptRows.map((receipt) => receipt.id)
        );
      if (error) throw error;
      lineItems = (data ?? []) as LineItem[];
    }

    const { data: earnedBadges, error: badgeError } = await supabase
      .from('user_badges')
      .select('badge_id, earned_at')
      .eq('user_id', userId);
    if (badgeError) throw badgeError;

    const { data: posts, error: postError } = await supabase
      .from('posts')
      .select('*')
      .eq('user_id', userId);
    if (postError) throw postError;

    return {
      exported_at: new Date().toISOString(),
      user: user as User,
      receipts: receiptRows,
      line_items: lineItems,
      earned_badges: (earnedBadges ?? []) as UserDataExport['earned_badges'],
      posts: (posts ?? []) as Post[],
    };
  } catch (error) {
    throw new Error(
      `Failed to export user data: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Permanently delete the signed-in account.
 * Requires the delete_own_account database function.
 */
export async function deleteOwnAccount(): Promise<void> {
  if (isDemoMode()) {
    demoDeleteAccount();
    return;
  }
  try {
    // Storage rejects SQL deletes. Remove the files through the API first.
    // A storage failure must not block deleting the account itself.
    await removeUserReceiptImages().catch(() => undefined);
    const { error } = await supabase.rpc('delete_own_account');
    if (error) throw new Error(error.message);
  } catch (error) {
    throw new Error(
      `Failed to delete account: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

// ── Nutrition Functions ────────────────────────────────────────────

interface NutritionData {
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
}

/** Minimum fuzzyMatch score before a catalog hit replaces a manual calorie entry. */
const FUZZY_NUTRITION_MIN = 0.75;

// Mock nutrition data for MVP - in production, integrate with Nutritionix API
const MOCK_NUTRITION_DB: Record<string, NutritionData> = {
  'big mac': { calories: 550, protein: 25, carbs: 45, fat: 28 },
  'mcchicken': { calories: 400, protein: 17, carbs: 39, fat: 20 },
  'fries': { calories: 320, protein: 4, carbs: 36, fat: 17 },
  'coke': { calories: 140, protein: 0, carbs: 39, fat: 0 },
  'chicken burrito': { calories: 450, protein: 35, carbs: 40, fat: 15 },
  'rice bowl': { calories: 520, protein: 18, carbs: 65, fat: 12 },
  'salad': { calories: 250, protein: 15, carbs: 20, fat: 10 },
  'pizza': { calories: 300, protein: 12, carbs: 36, fat: 12 },
  'taco': { calories: 170, protein: 9, carbs: 14, fat: 8 },
  'sandwich': { calories: 380, protein: 20, carbs: 42, fat: 15 },
  'pasta': { calories: 450, protein: 15, carbs: 60, fat: 10 },
  'burger': { calories: 500, protein: 28, carbs: 42, fat: 22 },
  'chicken wings': { calories: 320, protein: 30, carbs: 5, fat: 18 },
  'sushi': { calories: 280, protein: 12, carbs: 35, fat: 8 },
  'coffee': { calories: 5, protein: 0, carbs: 1, fat: 0 },
};

/**
 * Match a receipt item to the local nutrition catalog.
 * Exact, then substring, then fuzzy. Empty names never match.
 * Nutritionix is not called — that package is not approved yet.
 */
function findNutritionEntry(itemName: string): NutritionData | null {
  const normalizedName = itemName.toLowerCase().trim();
  if (!normalizedName) return null;

  const exact = MOCK_NUTRITION_DB[normalizedName];
  if (exact) return exact;

  for (const [dbItem, data] of Object.entries(MOCK_NUTRITION_DB)) {
    if (normalizedName.includes(dbItem) || dbItem.includes(normalizedName)) {
      return data;
    }
  }

  if (normalizedName.length < 4) return null;

  let best: NutritionData | null = null;
  let bestScore = 0;
  for (const [dbItem, data] of Object.entries(MOCK_NUTRITION_DB)) {
    const score = fuzzyMatch(normalizedName, dbItem);
    if (score > bestScore) {
      bestScore = score;
      best = data;
    }
  }

  if (best && bestScore >= FUZZY_NUTRITION_MIN) return best;
  return null;
}

export async function getNutritionData(itemName: string): Promise<NutritionData | null> {
  try {
    return findNutritionEntry(itemName);
  } catch (error) {
    console.error('Error fetching nutrition data:', error);
    return null;
  }
}

export async function batchGetNutrition(items: string[]): Promise<Map<string, NutritionData>> {
  const results = new Map<string, NutritionData>();

  for (const item of items) {
    const nutrition = await getNutritionData(item);
    if (nutrition) {
      results.set(item, nutrition);
    }
  }

  return results;
}

export function estimateCalories(itemName: string, quantity: number = 1): number {
  const nutrition = findNutritionEntry(itemName);
  return nutrition ? nutrition.calories * quantity : 0;
}
