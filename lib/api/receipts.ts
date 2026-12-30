import { supabase } from '@/lib/supabase';
import { isUuid } from '@/lib/uuid';
import {
  demoDeleteReceipt,
  demoFetchItemMedian,
  demoFetchLineItems,
  demoFetchReceipt,
  demoRecentReceipts,
  demoScannedRestaurantNames,
  demoReceiptHistory,
  demoScanStreak,
  demoWeekInReview,
  demoReplaceLineItems,
  demoSaveReceipt,
  demoFindPossibleDuplicateReceipts,
  demoFindReceiptByClientRequestId,
  demoSetReceiptImageHash,
  demoUpdateDraftReceipt,
  isDemoMode,
} from '@/lib/demo';
import { getReceiptImageUrl } from '@/lib/receiptImageStore';
import { assertAllowedUserText } from '@/lib/contentFilter';
import { bestMeals, SHARE_CARD_MEAL_LIMIT, type ShareMeal } from '@/lib/shareCard';
import {
  DuplicateReceiptQuery,
  ItemMedian,
  LineItem,
  PossibleDuplicateReceipt,
  Receipt,
} from '@/types';
import { asNumber, calculateValueScore } from '@/lib/utils';
import { localDay } from '@/lib/localDay';
import { isRealCalendarDate } from '@/lib/receiptReview';
import { historySort } from '@/lib/historySort';
import { normalizeReceiptSearch } from '@/lib/receiptSearch';
import { currentStreak } from '@/lib/streak';
import { summarizeWeek, weekStartsAt, type WeekInReview } from '@/lib/week';
import { withOfflineCache } from '@/lib/api/cache';
import { runRead } from '@/lib/api/read';
import { batchGetNutrition } from '@/lib/api/nutrition';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { isFiniteCoordinate, roundCoordinate } from '@/lib/location';
import { CITY_MAX, ITEM_NAME_MAX, RESTAURANT_NAME_MAX } from '@/lib/textLimits';
import {
  applyNewestPage,
  historyAfterFilter,
  historyCursorFrom,
  pageLimit,
  type HistoryCursor,
} from '@/lib/paging';

/** Distinct restaurant names from this diner's scored receipts. Drafts are skipped. */
export async function fetchScannedRestaurantNames(userId: string): Promise<string[]> {
  if (isDemoMode()) return demoScannedRestaurantNames(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_scanned_restaurant_names');
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    const rows = (data ?? []) as Array<{ restaurant_name?: string | null } | string>;
    return rows
      .map((row) => (typeof row === 'string' ? row : row.restaurant_name)?.trim() ?? '')
      .filter((name) => name.length > 0);
  } catch (error) {
    throw new Error(
      `Failed to fetch scanned restaurants: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Fetch a user's most recent receipts.
 */
export async function fetchRecentReceipts(
  userId: string,
  limit: number = 5
): Promise<Receipt[]> {
  if (isDemoMode()) return demoRecentReceipts(userId, limit);
  const cacheKey = `cache:receipts:${userId}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase
        .from('receipts')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) throw error;
      return (data ?? []) as Receipt[];
    },
    'Failed to fetch receipts',
  );
}

const HISTORY_LIMIT_DEFAULT = 20;
const HISTORY_LIMIT_MAX = 50;

/**
 * The signed-in user's scans. A query matches the restaurant name.
 * Newest is the default. Best deal orders by calories per dollar, and
 * highest spend orders by total. A tie keeps the newer scan, then the
 * smaller id. Pass the last row as `cursor` for the next page.
 * Home still uses fetchRecentReceipts for the latest five. This cache key is separate.
 */
export async function fetchReceiptHistory(
  userId: string,
  options: { query?: string; limit?: number; sort?: string; cursor?: HistoryCursor | null } = {},
): Promise<Receipt[]> {
  const needle = normalizeReceiptSearch(options.query);
  const sort = historySort(options.sort);
  const limit = pageLimit(options.limit, HISTORY_LIMIT_DEFAULT, HISTORY_LIMIT_MAX);
  const cursor = options.cursor ?? null;
  if (isDemoMode()) {
    return demoReceiptHistory(userId, { query: needle, sort, limit, cursor });
  }
  const cursorKey = cursor ? `${cursor.sortValue}:${cursor.createdAt}:${cursor.id}` : 'start';
  const cacheKey = `cache:receipt-history:${userId}:${needle}:${sort}:${limit}:${cursorKey}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      let query = supabase.from('receipts').select('*').eq('user_id', userId);
      if (needle) query = query.ilike('restaurant_name', `%${needle}%`);
      if (sort === 'score') {
        query = query.order('calories_per_dollar', { ascending: false, nullsFirst: false });
        query = query.order('created_at', { ascending: false }).order('id', { ascending: false });
        if (cursor) query = query.or(historyAfterFilter(sort, cursor));
        const { data, error } = await query.limit(limit);
        if (error) throw error;
        return (data ?? []) as Receipt[];
      }
      if (sort === 'spend') {
        query = query.order('total', { ascending: false, nullsFirst: false });
        query = query.order('created_at', { ascending: false }).order('id', { ascending: false });
        if (cursor) query = query.or(historyAfterFilter(sort, cursor));
        const { data, error } = await query.limit(limit);
        if (error) throw error;
        return (data ?? []) as Receipt[];
      }
      const { data, error } = await applyNewestPage(query, limit, cursor);
      if (error) throw error;
      return (data ?? []) as Receipt[];
    },
    'Failed to fetch receipt history',
  );
}

export { historyCursorFrom };

/**
 * Consecutive local calendar days with a scored receipt, ending today or yesterday.
 * Drafts are skipped. The same day rule the streak badge uses.
 */
export async function fetchScanStreak(userId: string): Promise<number> {
  if (isDemoMode()) return demoScanStreak(userId);
  const cacheKey = `cache:streak:${userId}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase
        .from('receipts')
        .select('created_at')
        .eq('user_id', userId)
        .gt('total', 0);
      if (error) throw error;
      return currentStreak(
        ((data ?? []) as Array<{ created_at: string }>).map((row) => row.created_at),
      );
    },
    'Failed to fetch streak',
  );
}

/**
 * This week's scored receipts for the signed-in user.
 * The window is the last 7 local calendar days, including today.
 * The weekly leaderboard stays a rolling 7×24h window shared by every diner.
 * Calories per dollar is total calories divided by total spend.
 */
export async function fetchWeekInReview(userId: string): Promise<WeekInReview> {
  const since = weekStartsAt();
  if (isDemoMode()) return demoWeekInReview(userId, since);
  const cacheKey = `cache:week-review:${userId}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase
        .from('receipts')
        .select('id, restaurant_name, total, total_calories, calories_per_dollar, created_at')
        .eq('user_id', userId)
        .gt('total', 0)
        .gte('created_at', since);
      if (error) throw error;
      return summarizeWeek(
        ((data ?? []) as Array<{
          id: string;
          restaurant_name: string;
          total: number | string | null;
          total_calories: number | string | null;
          calories_per_dollar: number | string | null;
          created_at: string;
        }>).map((row) => ({
          id: row.id,
          restaurantName: row.restaurant_name,
          total: row.total,
          totalCalories: row.total_calories,
          caloriesPerDollar: row.calories_per_dollar,
          createdAt: row.created_at,
        })),
      );
    },
    'Failed to fetch week in review',
  );
}

/**
 * The signed-in user's highest calories-per-dollar meals for the share card.
 */
export async function fetchBestMeals(userId: string): Promise<ShareMeal[]> {
  if (isDemoMode()) {
    return bestMeals(demoRecentReceipts(userId, 50), SHARE_CARD_MEAL_LIMIT);
  }
  const cacheKey = `cache:best-meals:${userId}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await supabase
        .from('receipts')
        .select('*')
        .eq('user_id', userId)
        .gt('total', 0)
        .order('calories_per_dollar', { ascending: false })
        .limit(20);

      if (error) throw error;
      return bestMeals((data ?? []) as Receipt[], SHARE_CARD_MEAL_LIMIT);
    },
    'Failed to fetch best meals',
    { skipUnreadableCache: true },
  );
}

/**
 * Save a receipt. total_scans and best_value_score are derived by
 * recalculate_user_stats from receipts with total > 0, so each receipt
 * counts once. Writing those columns here ran after the trigger and
 * incremented the same receipt again.
 * location_city is written only when the caller provides one. Omitting it
 * leaves the stored city in place.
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
    locationLat?: number | null;
    locationLng?: number | null;
    imageHash?: string | null;
    tax?: number;
    receiptDate?: string | null;
    clientRequestId?: string | null;
  }
): Promise<Receipt> {
  const rawLat = params.locationLat ?? null;
  const rawLng = params.locationLng ?? null;
  const rounded = isFiniteCoordinate(rawLat, rawLng) && rawLat != null && rawLng != null
    ? roundCoordinate(rawLat, rawLng)
    : null;
  assertAllowedUserText(params.restaurantName);
  if (isDemoMode()) {
    return demoSaveReceipt(receiptId, userId, {
      ...params,
      locationLat: rounded?.latitude ?? params.locationLat,
      locationLng: rounded?.longitude ?? params.locationLng,
    });
  }
  try {
    if (!userId) {
      throw new Error('missing user');
    }

    const {
      restaurantName,
      subtotal,
      total,
      totalCalories,
      locationCity,
      imageHash,
      tax,
      receiptDate,
      clientRequestId,
    } = params;
    const storedTax = tax != null && Number.isFinite(tax) ? Math.max(0, tax) : Math.max(0, total - subtotal);
    const valueScore = calculateValueScore(totalCalories, total);
    const storedHash = imageHash?.trim().toLowerCase() ?? '';
    const storedClientRequestId = clientRequestId?.trim() || '';
    const patch = {
      restaurant_name: restaurantName.trim().slice(0, RESTAURANT_NAME_MAX),
      subtotal,
      tax: storedTax,
      total,
      total_calories: totalCalories,
      calories_per_dollar: parseFloat(valueScore.toFixed(2)),
      value_score: Math.round(valueScore),
      ...(receiptDate !== undefined
        ? { receipt_date: receiptDate?.trim() ? receiptDate.trim() : null }
        : {}),
      ...(locationCity ? { location_city: locationCity.trim().slice(0, CITY_MAX) } : {}),
      ...(rounded
        ? { location_lat: rounded.latitude, location_lng: rounded.longitude }
        : {}),
      ...(storedHash ? { image_hash: storedHash } : {}),
      ...(storedClientRequestId ? { client_request_id: storedClientRequestId } : {}),
    };

    if (!storedClientRequestId) {
      const { data, error } = await supabase
        .from('receipts')
        .update(patch)
        .eq('id', receiptId)
        .select()
        .single();

      if (error) throw error;
      return data as Receipt;
    }

    const updated = await supabase
      .from('receipts')
      .update(patch)
      .eq('id', receiptId)
      .eq('user_id', userId)
      .select()
      .maybeSingle();
    if (updated.error) throw updated.error;
    if (updated.data) return updated.data as Receipt;

    const existing = await findReceiptByClientRequestId(userId, storedClientRequestId);
    if (existing) return existing;

    const inserted = await supabase
      .from('receipts')
      .insert({
        ...(isUuid(receiptId) ? { id: receiptId } : {}),
        user_id: userId,
        ...patch,
        client_request_id: storedClientRequestId,
      })
      .select()
      .single();

    if (inserted.error) {
      if (isUniqueViolation(inserted.error)) {
        const raced = await findReceiptByClientRequestId(userId, storedClientRequestId);
        if (raced) return raced;
      }
      throw inserted.error;
    }
    return inserted.data as Receipt;
  } catch (error) {
    throw new Error(
      `Failed to save receipt: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  if (code === '23505') return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.toLowerCase().includes('duplicate key');
}

export async function findReceiptByClientRequestId(
  userId: string,
  clientRequestId: string,
): Promise<Receipt | null> {
  if (isDemoMode()) {
    return demoFindReceiptByClientRequestId(userId, clientRequestId);
  }
  const { data, error } = await supabase
    .from('receipts')
    .select('*')
    .eq('user_id', userId)
    .eq('client_request_id', clientRequestId)
    .maybeSingle();
  if (error) throw error;
  return (data as Receipt | null) ?? null;
}

/**
 * Keep review corrections on an unfinished draft. Total stays 0 so stats,
 * badges, and crowd prices do not see the receipt until the diner confirms.
 */
export async function updateDraftReceipt(
  receiptId: string,
  userId: string,
  params: {
    restaurantName?: string;
    locationCity?: string;
    subtotal?: number;
    tax?: number;
    receiptDate?: string | null;
    rawOcrText?: string;
  },
): Promise<void> {
  if (params.restaurantName) assertAllowedUserText(params.restaurantName);
  if (isDemoMode()) {
    demoUpdateDraftReceipt(receiptId, userId, params);
    return;
  }
  try {
    if (!userId) throw new Error('missing user');
    const patch: Record<string, string | number | null> = {};
    if (params.restaurantName?.trim()) {
      patch.restaurant_name = params.restaurantName.trim().slice(0, RESTAURANT_NAME_MAX);
    }
    if (params.locationCity != null) patch.location_city = params.locationCity.trim().slice(0, CITY_MAX);
    if (params.subtotal != null && Number.isFinite(params.subtotal) && params.subtotal >= 0) {
      patch.subtotal = params.subtotal;
    }
    if (params.tax != null && Number.isFinite(params.tax) && params.tax >= 0) {
      patch.tax = params.tax;
    }
    if (params.receiptDate !== undefined) {
      patch.receipt_date = params.receiptDate?.trim() ? params.receiptDate.trim() : null;
    }
    if (params.rawOcrText != null) patch.raw_ocr_text = params.rawOcrText;
    if (Object.keys(patch).length === 0) return;

    const { error } = await supabase
      .from('receipts')
      .update(patch)
      .eq('id', receiptId)
      .eq('user_id', userId)
      .lte('total', 0);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update draft receipt: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Parse a receipt photo with the active parser. Default is the vision scan. */
export { parseReceiptImage } from '@/lib/receiptParser';
export type { ParsedReceipt, ReceiptParser } from '@/lib/receiptParser';

interface ReceiptServiceModule {
  createDraftReceipt: (userId: string, imageUri?: string, ocrText?: string) => Promise<string>;
  deleteReceipt: (receiptId: string) => Promise<void>;
  addLineItems: (
    receiptId: string,
    items: Array<{ item_name: string; price: number; quantity: number }>,
  ) => Promise<LineItem[]>;
  getReceiptWithItems: (
    receiptId: string,
  ) => Promise<{ receipt: Receipt; lineItems: LineItem[] } | null>;
  getUserReceipts: (
    userId: string,
    options?: { limit?: number; offset?: number },
  ) => Promise<Receipt[]>;
}

interface ReceiptStorageModule {
  uploadReceiptImage: (userId: string, receiptId: string, localUri: string) => Promise<string>;
}

function loadReceiptService(): ReceiptServiceModule {
  // Loaded on use so integration tests of other API calls do not pull in
  // expo-file-system. Jest cannot eval dynamic import() here.
  return require('@/lib/services/receipt') as ReceiptServiceModule;
}

function loadReceiptStorage(): ReceiptStorageModule {
  return require('@/lib/services/storage') as ReceiptStorageModule;
}

interface ReceiptHashModule {
  hashReceiptImage: (uri: string | null | undefined) => Promise<string | null>;
}

function loadReceiptHash(): ReceiptHashModule {
  return require('@/lib/receiptHash') as ReceiptHashModule;
}

interface ReceiptPrepareModule {
  prepareReceiptImage: (uri: string) => Promise<string>;
}

function loadReceiptPrepare(): ReceiptPrepareModule {
  return require('@/lib/receiptImagePrepare') as ReceiptPrepareModule;
}

/** Hash a local receipt photo. Screens call this through lib/api. */
export function hashReceiptImage(uri: string | null | undefined): Promise<string | null> {
  return loadReceiptHash().hashReceiptImage(uri);
}

async function persistReceiptImageHash(receiptId: string, imageHash: string): Promise<void> {
  if (isDemoMode()) {
    demoSetReceiptImageHash(receiptId, imageHash);
    return;
  }
  const { error } = await supabase
    .from('receipts')
    .update({ image_hash: imageHash })
    .eq('id', receiptId);
  if (error) throw error;
}

export function createDraftReceipt(
  userId: string,
  imageUri?: string,
  ocrText?: string,
): Promise<string> {
  return loadReceiptService().createDraftReceipt(userId, imageUri, ocrText);
}

export function addLineItems(
  receiptId: string,
  items: Array<{ item_name: string; price: number; quantity: number }>,
): Promise<LineItem[]> {
  return loadReceiptService().addLineItems(receiptId, items);
}

export function deleteReceipt(receiptId: string): Promise<void> {
  return loadReceiptService().deleteReceipt(receiptId);
}

export function getReceiptWithItems(
  receiptId: string,
): Promise<{ receipt: Receipt; lineItems: LineItem[] } | null> {
  return loadReceiptService().getReceiptWithItems(receiptId);
}

export function getUserReceipts(
  userId: string,
  options?: { limit?: number; offset?: number },
): Promise<Receipt[]> {
  return loadReceiptService().getUserReceipts(userId, options);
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
    const receiptId = await loadReceiptService().createDraftReceipt(userId, localUri);
    const preparedUri = await loadReceiptPrepare().prepareReceiptImage(localUri);
    try {
      const imageHash = await hashReceiptImage(preparedUri);
      if (imageHash) await persistReceiptImageHash(receiptId, imageHash);
    } catch {
      // A missing hash only drops photo matching. The scan still continues.
    }
    try {
      const imagePath = await loadReceiptStorage().uploadReceiptImage(userId, receiptId, preparedUri);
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
    await loadReceiptService().deleteReceipt(receiptId);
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
  id?: string;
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
      ...(item.id ? { id: item.id } : {}),
      item_name: item.item_name.trim().slice(0, ITEM_NAME_MAX),
      price: item.price,
      quantity: item.quantity,
      calories: item.calories ?? (match ? match.calories * item.quantity : null),
      protein_g: match?.protein ?? null,
      carbs_g: match?.carbs ?? null,
      fat_g: match?.fat ?? null,
      matched_confidence: match ? (match.matchedConfidence ?? (match.confidence === 'low' ? 0.4 : 0.7)) : null,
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
  if (isDemoMode()) return localUri;
  try {
    const preparedUri = await loadReceiptPrepare().prepareReceiptImage(localUri);
    return await loadReceiptStorage().uploadReceiptImage(userId, receiptId, preparedUri);
  } catch (error) {
    throw new Error(
      `Failed to store receipt photo: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Signed URL for a private receipt photo. Screens call this, not storage. */
export async function resolveReceiptImageUrl(imagePath: string): Promise<string> {
  try {
    return await runRead(() => getReceiptImageUrl(imagePath));
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Failed to load receipt photo')) {
      throw error;
    }
    throw new Error(
      `Failed to load receipt photo: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function asDuplicateRule(value: unknown): PossibleDuplicateReceipt['matched_rule'] | null {
  if (value === 'details' || value === 'photo' || value === 'both') return value;
  return null;
}

/**
 * Receipts this diner already saved that look like the one about to be saved.
 * Same restaurant key, city key, total, and local calendar day, or the same
 * photo hash. Drafts are skipped. Other diners' receipts never match.
 */
export async function findPossibleDuplicateReceipts(
  query: DuplicateReceiptQuery,
): Promise<PossibleDuplicateReceipt[]> {
  if (isDemoMode()) return demoFindPossibleDuplicateReceipts(query);
  try {
    const reviewed = query.receiptDate?.trim() ?? '';
    const day = reviewed && isRealCalendarDate(reviewed) ? reviewed : localDay(query.createdAt);
    if (!day) return [];
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('find_possible_duplicate_receipts', {
        p_restaurant: query.restaurantName,
        p_city: query.city ?? '',
        p_total: query.total,
        p_day: day,
        p_image_hash: query.imageHash?.trim() ? query.imageHash.trim().toLowerCase() : null,
        p_exclude_id: query.excludeReceiptId ?? null,
      });
      if (result.error) throw result.error;
      return result;
    });
    return ((data ?? []) as Array<Record<string, unknown>>)
      .map((row) => {
        const rule = asDuplicateRule(row.matched_rule);
        const id = typeof row.id === 'string' ? row.id : '';
        const createdAt = typeof row.created_at === 'string' ? row.created_at : '';
        const restaurantName = typeof row.restaurant_name === 'string' ? row.restaurant_name : '';
        if (!rule || !id || !createdAt) return null;
        return {
          id,
          created_at: createdAt,
          total: asNumber(row.total as number | string | null),
          restaurant_name: restaurantName,
          matched_rule: rule,
        };
      })
      .filter((row): row is PossibleDuplicateReceipt => row != null);
  } catch (error) {
    throw new Error(
      `Failed to check duplicate receipts: ${
        error instanceof Error
          ? error.message
          : error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string'
            ? (error as { message: string }).message
            : String(error)
      }`,
    );
  }
}

/**
 * Fetch a single receipt by ID.
 */
export async function fetchReceipt(receiptId: string): Promise<Receipt> {
  if (isDemoMode()) return demoFetchReceipt(receiptId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('receipts')
        .select('*')
        .eq('id', receiptId)
        .single();
      if (result.error) throw result.error;
      return result;
    });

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
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('line_items')
        .select('*')
        .eq('receipt_id', receiptId)
        .order('created_at', { ascending: true });
      if (result.error) throw result.error;
      return result;
    });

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
      query = query.eq('restaurant_key', restaurantKey(restaurantName));
    }
    if (city?.trim()) {
      query = query.eq('city_key', cityKey(city));
    }

    const { data, error } = await runRead(async () => {
      const result = await query.limit(1);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    const row = ((data ?? []) as ItemMedian[])[0];
    return row ?? null;
  } catch (error) {
    throw new Error(
      `Failed to fetch item median: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
