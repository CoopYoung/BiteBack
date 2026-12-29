import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { itemKey } from '@/lib/ratings';
import {
  BITTER_CONFIDENCE_MED_MIN,
  bitterBand,
  bitterBandLabel,
  bitterConfidence,
  type BitterBand,
  type BitterConfidence,
} from '@/lib/bitterScale';
import { BITTER_USER_RECEIPT_CAP } from '@/lib/bitterWeights';
import type { DietaryPreferences } from '@/types';

export const DISH_SEARCH_QUERY_MAX = 80;
export const DISH_SEARCH_PAGE_SIZE = 20;
export const DISH_SEARCH_PAGE_MAX = 50;
/** Dishes below this sample count stay off the ranked list. */
export const DISH_SEARCH_MIN_SAMPLES = 2;
/** Medium-confidence floor. Lower-sample dishes sort after these. */
export const DISH_SEARCH_RANK_MIN_SAMPLES = BITTER_CONFIDENCE_MED_MIN;

export const DISH_SEARCH_SORTS = ['bitter', 'price', 'value'] as const;
export type DishSearchSort = (typeof DISH_SEARCH_SORTS)[number];

export const DISH_SEARCH_SEEN_DAYS = [30, 90] as const;
export type DishSearchSeenDays = (typeof DISH_SEARCH_SEEN_DAYS)[number];

export interface DishSearchCursor {
  rankBucket: number;
  /** Null when the cursor dish has no typical price (price sort) or value. */
  sortValue: number | null;
  restaurantKey: string;
  itemKey: string;
}

export interface DishSearchFilters {
  maxPrice?: number | null;
  minCalories?: number | null;
  matchDiet?: boolean;
  seenDays?: DishSearchSeenDays | null;
  sort?: DishSearchSort;
}

export interface DishSearchHit {
  itemKey: string;
  itemName: string;
  restaurantKey: string;
  restaurantName: string;
  cityKey: string;
  city: string;
  typicalPrice: number | null;
  typicalCalories: number | null;
  caloriesPerDollar: number | null;
  score: number;
  band: BitterBand;
  bandLabel: string;
  confidence: BitterConfidence;
  sampleCount: number;
  lastSeenAt: string | null;
  rankBucket: number;
  /** Null when the dish has no typical price (price sort) or calories per dollar. */
  sortValue: number | null;
}

export interface DishSearchSample {
  itemName: string;
  restaurantName: string;
  city: string;
  price: number;
  calories: number | null;
  seenAt: string;
  userId: string;
  vegetarianUp?: number;
  vegetarianDown?: number;
  score?: number;
  hidden?: boolean;
  blocked?: boolean;
}

export function normalizeDishSearch(query: string | undefined): string {
  return (query ?? '').trim().slice(0, DISH_SEARCH_QUERY_MAX);
}

export function dishSearchPageSize(limit: number | undefined): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : DISH_SEARCH_PAGE_SIZE;
  return Math.min(DISH_SEARCH_PAGE_MAX, Math.max(1, raw));
}

export function isDishSearchSort(value: string | undefined): value is DishSearchSort {
  return value === 'bitter' || value === 'price' || value === 'value';
}

export function isDishSearchSeenDays(value: number | null | undefined): value is DishSearchSeenDays {
  return value === 30 || value === 90;
}

/** Vegetarian crowd tags are the only diet signal the dish data supports. */
export function dietUsesVegetarianTags(diet: DietaryPreferences | null | undefined): boolean {
  return diet?.vegetarian === true || diet?.vegan === true;
}

export function dishRankBucket(sampleCount: number): number {
  return sampleCount >= DISH_SEARCH_RANK_MIN_SAMPLES ? 1 : 0;
}

/** Keep the newest receipts from each diner, up to the Bitter Scale receipt cap. */
export function capDishSamples(rows: DishSearchSample[]): DishSearchSample[] {
  const byUser = new Map<string, DishSearchSample[]>();
  for (const row of rows) {
    const list = byUser.get(row.userId) ?? [];
    list.push(row);
    byUser.set(row.userId, list);
  }
  const kept: DishSearchSample[] = [];
  for (const list of byUser.values()) {
    list.sort((left, right) => right.seenAt.localeCompare(left.seenAt));
    kept.push(...list.slice(0, BITTER_USER_RECEIPT_CAP));
  }
  return kept;
}

/** Unknown price or value is null and sorts last, matching search_city_dishes. */
export function dishSortValue(
  sort: DishSearchSort,
  row: { score: number; typicalPrice: number | null; caloriesPerDollar: number | null },
): number | null {
  if (sort === 'price') return row.typicalPrice;
  if (sort === 'value') return row.caloriesPerDollar;
  return row.score;
}

/**
 * Orders two sort values the way the SQL ORDER BY does: price ascending,
 * otherwise descending, with nulls last. Negative when left comes first.
 */
function compareSortValues(sort: DishSearchSort, left: number | null, right: number | null): number {
  if (left == null && right == null) return 0;
  if (left == null) return 1;
  if (right == null) return -1;
  if (left === right) return 0;
  if (sort === 'price') return left < right ? -1 : 1;
  return left > right ? -1 : 1;
}

function compareHits(sort: DishSearchSort, left: DishSearchHit, right: DishSearchHit): number {
  if (right.rankBucket !== left.rankBucket) return right.rankBucket - left.rankBucket;
  const bySort = compareSortValues(sort, left.sortValue, right.sortValue);
  if (bySort !== 0) return bySort;
  const restaurant = left.restaurantKey.localeCompare(right.restaurantKey);
  if (restaurant !== 0) return restaurant;
  return left.itemKey.localeCompare(right.itemKey);
}

export function isAfterDishCursor(
  sort: DishSearchSort,
  row: DishSearchHit,
  cursor: DishSearchCursor | null | undefined,
): boolean {
  if (!cursor) return true;
  if (row.rankBucket !== cursor.rankBucket) return row.rankBucket < cursor.rankBucket;
  // compareSortValues puts nulls last, so a null cursor sort only lets later
  // null rows through via the key tie-break below.
  const bySort = compareSortValues(sort, row.sortValue, cursor.sortValue ?? null);
  if (bySort !== 0) return bySort > 0;
  const restaurant = row.restaurantKey.localeCompare(cursor.restaurantKey);
  if (restaurant !== 0) return restaurant > 0;
  return row.itemKey.localeCompare(cursor.itemKey) > 0;
}

export function dishCursorFrom(row: DishSearchHit): DishSearchCursor {
  return {
    rankBucket: row.rankBucket,
    sortValue: row.sortValue,
    restaurantKey: row.restaurantKey,
    itemKey: row.itemKey,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const low = sorted[mid - 1];
  const high = sorted[mid];
  if (low == null || high == null) return null;
  return (low + high) / 2;
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((left, right) => {
    if (right[1] !== left[1]) return right[1] - left[1];
    return left[0].localeCompare(right[0]);
  })[0]?.[0] ?? '';
}

export function aggregateDishSearchHits(
  samples: DishSearchSample[],
  options: {
    city: string;
    query: string;
    filters?: DishSearchFilters;
    now?: Date;
  },
): DishSearchHit[] {
  const cityMatch = cityKey(options.city);
  const needle = normalizeDishSearch(options.query).toLowerCase();
  if (!cityMatch || !needle) return [];
  const sort = options.filters?.sort && isDishSearchSort(options.filters.sort)
    ? options.filters.sort
    : 'bitter';
  const seenDays = options.filters?.seenDays;
  const cutoff =
    isDishSearchSeenDays(seenDays) && options.now
      ? options.now.getTime() - seenDays * 24 * 60 * 60 * 1000
      : isDishSearchSeenDays(seenDays)
        ? Date.now() - seenDays * 24 * 60 * 60 * 1000
        : null;
  const grouped = new Map<string, DishSearchSample[]>();

  for (const sample of samples) {
    if (sample.hidden || sample.blocked) continue;
    if (cityKey(sample.city) !== cityMatch) continue;
    const key = itemKey(sample.itemName);
    if (!key || !key.includes(needle)) continue;
    if (cutoff != null && new Date(sample.seenAt).getTime() < cutoff) continue;
    const groupKey = `${restaurantKey(sample.restaurantName)}|${key}`;
    const list = grouped.get(groupKey) ?? [];
    list.push(sample);
    grouped.set(groupKey, list);
  }

  const hits: DishSearchHit[] = [];
  for (const rawRows of grouped.values()) {
    const rows = capDishSamples(rawRows);
    const prices = rows.map((row) => row.price).filter((price) => price > 0);
    const calories = rows
      .map((row) => row.calories)
      .filter((value): value is number => value != null && value >= 0);
    const typicalPrice = median(prices);
    const typicalCalories = median(calories);
    const caloriesPerDollar =
      typicalPrice != null && typicalPrice > 0 && typicalCalories != null
        ? typicalCalories / typicalPrice
        : null;
    const sampleCount = rows.length;
    if (sampleCount < DISH_SEARCH_MIN_SAMPLES) continue;
    if (
      options.filters?.maxPrice != null &&
      Number.isFinite(options.filters.maxPrice) &&
      (typicalPrice == null || typicalPrice > options.filters.maxPrice)
    ) {
      continue;
    }
    if (
      options.filters?.minCalories != null &&
      Number.isFinite(options.filters.minCalories) &&
      (typicalCalories == null || typicalCalories < options.filters.minCalories)
    ) {
      continue;
    }
    if (options.filters?.matchDiet) {
      const up = rows.reduce((sum, row) => sum + (row.vegetarianUp ?? 0), 0);
      const down = rows.reduce((sum, row) => sum + (row.vegetarianDown ?? 0), 0);
      if (up <= down) continue;
    }
    const score = rows.find((row) => row.score != null)?.score ?? 50;
    const lastSeenAt = rows
      .map((row) => row.seenAt)
      .sort()
      .at(-1) ?? null;
    const rankBucket = dishRankBucket(sampleCount);
    const hit: DishSearchHit = {
      itemKey: itemKey(rows[0]?.itemName ?? ''),
      itemName: mostCommon(rows.map((row) => row.itemName)),
      restaurantKey: restaurantKey(rows[0]?.restaurantName ?? ''),
      restaurantName: mostCommon(rows.map((row) => row.restaurantName)),
      cityKey: cityMatch,
      city: mostCommon(rows.map((row) => row.city)),
      typicalPrice,
      typicalCalories: typicalCalories == null ? null : Math.round(typicalCalories),
      caloriesPerDollar,
      score,
      band: bitterBand(score),
      bandLabel: bitterBandLabel(score),
      confidence: bitterConfidence(sampleCount),
      sampleCount,
      lastSeenAt,
      rankBucket,
      sortValue: 0,
    };
    hit.sortValue = dishSortValue(sort, hit);
    hits.push(hit);
  }

  hits.sort((left, right) => compareHits(sort, left, right));
  return hits;
}

export function pageDishSearchHits(
  hits: DishSearchHit[],
  options: { limit?: number; cursor?: DishSearchCursor | null; sort?: DishSearchSort } = {},
): DishSearchHit[] {
  const sort = options.sort && isDishSearchSort(options.sort) ? options.sort : 'bitter';
  const limit = dishSearchPageSize(options.limit);
  return hits.filter((row) => isAfterDishCursor(sort, row, options.cursor)).slice(0, limit);
}
