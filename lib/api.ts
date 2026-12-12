import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { Receipt, Badge, LeaderboardEntry, User, LineItem, ItemMedian, Post, UserDataExport } from '@/types';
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
} from '@/lib/demo';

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
 * Fetch leaderboard entries ranked by best value score.
 */
export async function fetchLeaderboard(
  filter: 'weekly' | 'alltime' = 'alltime',
  limit: number = 50,
  city?: string
): Promise<LeaderboardEntry[]> {
  if (isDemoMode()) return demoLeaderboard(city);
  const cacheKey = `cache:leaderboard:${filter}:${city ?? 'all'}`;
  try {
    let query = supabase
      .from('users')
      .select('*')
      .order('best_value_score', { ascending: false })
      .limit(limit);

    if (filter === 'weekly') {
      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      query = query.gte('updated_at', weekAgo.toISOString());
    }

    if (city) {
      query = query.eq('city', city);
    }

    const { data, error } = await query;
    if (error) throw error;

    const entries = (data ?? []).map((userData, index) => ({
      rank: index + 1,
      user: userData as User,
      best_score: (userData as User).best_value_score,
      total_scans: (userData as User).total_scans,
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
 * Save/finalize a receipt and update user stats.
 * Returns the saved receipt.
 */
export async function saveReceipt(
  receiptId: string,
  userId: string,
  params: {
    restaurantName: string;
    subtotal: number;
    total: number;
    totalCalories: number;
    currentTotalScans: number;
    currentBestScore: number;
    locationCity?: string;
  }
): Promise<Receipt> {
  if (isDemoMode()) return demoSaveReceipt(receiptId, userId, params);
  try {
    const {
      restaurantName,
      subtotal,
      total,
      totalCalories,
      currentTotalScans,
      currentBestScore,
      locationCity,
    } = params;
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

    // Update user stats
    const newTotalScans = currentTotalScans + 1;
    const newBestScore = Math.max(currentBestScore, valueScore);
    const { error: userError } = await supabase
      .from('users')
      .update({
        total_scans: newTotalScans,
        best_value_score: newBestScore,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (userError) {
      throw new Error(`Failed to update user stats: ${userError.message}`);
    }

    return data as Receipt;
  } catch (error) {
    throw new Error(
      `Failed to save receipt: ${error instanceof Error ? error.message : String(error)}`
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
    const { error } = await supabase.rpc('delete_own_account');
    if (error) throw error;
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
