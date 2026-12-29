import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { itemKey } from '@/lib/ratings';
import {
  bitterBand,
  bitterBandLabel,
  bitterConfidence,
  type BitterBand,
  type BitterConfidence,
} from '@/lib/bitterScale';
import { BITTER_USER_RATING_CAP, BITTER_USER_RECEIPT_CAP } from '@/lib/bitterWeights';
import { DISH_SEARCH_MIN_SAMPLES } from '@/lib/dishSearch';

export const DISH_DETAIL_SIMILAR_LIMIT = 5;
export const DISH_DETAIL_HISTORY_WEEKS = 26;
export const DISH_DETAIL_BITTER_WEEKS = 8;
export const DISH_DETAIL_TAG_LIMIT = 8;
export const DISH_DETAIL_MIN_SAMPLES = DISH_SEARCH_MIN_SAMPLES;

export interface DishPriceWeek {
  weekStart: string;
  medianPrice: number | null;
  sampleCount: number;
}

export interface DishBitterWeek {
  weekStart: string;
  score: number;
  band: BitterBand;
  sampleCount: number;
}

export interface DishTagTally {
  tag: string;
  upVotes: number;
  downVotes: number;
}

export interface DishSimilarHit {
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
  sampleCount: number;
}

export interface DishDetail {
  itemKey: string;
  itemName: string;
  restaurantKey: string;
  restaurantName: string;
  cityKey: string;
  city: string;
  typicalPrice: number | null;
  typicalCalories: number | null;
  priceMin: number | null;
  priceMax: number | null;
  caloriesMin: number | null;
  caloriesMax: number | null;
  caloriesPerDollar: number | null;
  score: number | null;
  band: BitterBand | null;
  bandLabel: string | null;
  confidence: BitterConfidence | null;
  sampleCount: number;
  tasteAvg: number | null;
  qualityAvg: number | null;
  portionAvg: number | null;
  wouldOrderAgainPct: number | null;
  ratingCount: number;
  priceHistory: DishPriceWeek[];
  bitterHistory: DishBitterWeek[];
  tags: DishTagTally[];
  similarDishes: DishSimilarHit[];
}

export interface DishDetailRow {
  item_key?: unknown;
  item_name?: unknown;
  restaurant_key?: unknown;
  restaurant_name?: unknown;
  city_key?: unknown;
  city?: unknown;
  typical_price?: unknown;
  typical_calories?: unknown;
  price_min?: unknown;
  price_max?: unknown;
  calories_min?: unknown;
  calories_max?: unknown;
  calories_per_dollar?: unknown;
  score?: unknown;
  band?: unknown;
  confidence?: unknown;
  sample_count?: unknown;
  taste_avg?: unknown;
  quality_avg?: unknown;
  portion_avg?: unknown;
  would_order_again_pct?: unknown;
  rating_count?: unknown;
  price_history?: unknown;
  bitter_history?: unknown;
  tags?: unknown;
  similar_dishes?: unknown;
}

export interface DishDetailSample {
  itemName: string;
  restaurantName: string;
  city: string;
  price: number;
  calories: number | null;
  seenAt: string;
  userId: string;
  hidden?: boolean;
  blocked?: boolean;
}

export interface DishDetailRating {
  userId: string;
  itemKey: string;
  restaurantKey: string;
  cityKey: string;
  taste: number | null;
  quality: number | null;
  portion: number | null;
  wouldOrderAgain: boolean | null;
  createdAt: string;
  hidden?: boolean;
  blocked?: boolean;
  scoreExcluded?: boolean;
}

export interface DishDetailTagVote {
  userId: string;
  itemName: string;
  restaurantName: string;
  tag: string;
  vote: 1 | -1;
  hidden?: boolean;
  blocked?: boolean;
}

function asFinite(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asInt(value: unknown): number | null {
  const parsed = asFinite(value);
  return parsed == null ? null : Math.round(parsed);
}

function asBand(value: unknown, score: number | null): BitterBand | null {
  if (value === 'sweet' || value === 'solid' || value === 'meh' || value === 'bitter') {
    return value;
  }
  return score == null ? null : bitterBand(score);
}

function asConfidence(value: unknown, sampleCount: number): BitterConfidence | null {
  if (value === 'high' || value === 'med' || value === 'low') return value;
  return sampleCount > 0 ? bitterConfidence(sampleCount) : null;
}

function asJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asPriceWeek(value: unknown): DishPriceWeek | null {
  const row = asRecord(value);
  if (!row) return null;
  const week =
    typeof row.week_start === 'string'
      ? row.week_start.slice(0, 10)
      : typeof row.weekStart === 'string'
        ? row.weekStart.slice(0, 10)
        : '';
  if (!week) return null;
  return {
    weekStart: week,
    medianPrice: asFinite(row.median_price ?? row.medianPrice),
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count ?? row.sampleCount) ?? 0)),
  };
}

function asBitterWeek(value: unknown): DishBitterWeek | null {
  const row = asRecord(value);
  if (!row) return null;
  const score = asFinite(row.score);
  const week =
    typeof row.week_start === 'string'
      ? row.week_start.slice(0, 10)
      : typeof row.weekStart === 'string'
        ? row.weekStart.slice(0, 10)
        : '';
  if (score == null || !week) return null;
  return {
    weekStart: week,
    score,
    band: asBand(row.band, score) ?? bitterBand(score),
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count ?? row.sampleCount) ?? 0)),
  };
}

function asTag(value: unknown): DishTagTally | null {
  const row = asRecord(value);
  if (!row) return null;
  const tag = typeof row.tag === 'string' ? row.tag.trim() : '';
  if (!tag) return null;
  return {
    tag,
    upVotes: Math.max(0, Math.floor(asFinite(row.up_votes ?? row.upVotes) ?? 0)),
    downVotes: Math.max(0, Math.floor(asFinite(row.down_votes ?? row.downVotes) ?? 0)),
  };
}

function asSimilar(value: unknown): DishSimilarHit | null {
  const row = asRecord(value);
  if (!row) return null;
  const item = typeof row.item_key === 'string' ? row.item_key : typeof row.itemKey === 'string' ? row.itemKey : '';
  const restaurant =
    typeof row.restaurant_key === 'string'
      ? row.restaurant_key
      : typeof row.restaurantKey === 'string'
        ? row.restaurantKey
        : '';
  const score = asFinite(row.score);
  if (!item || !restaurant || score == null) return null;
  return {
    itemKey: item,
    itemName:
      typeof row.item_name === 'string' && row.item_name
        ? row.item_name
        : typeof row.itemName === 'string' && row.itemName
          ? row.itemName
          : item,
    restaurantKey: restaurant,
    restaurantName:
      typeof row.restaurant_name === 'string' && row.restaurant_name
        ? row.restaurant_name
        : typeof row.restaurantName === 'string' && row.restaurantName
          ? row.restaurantName
          : restaurant,
    cityKey: typeof row.city_key === 'string' ? row.city_key : typeof row.cityKey === 'string' ? row.cityKey : '',
    city: typeof row.city === 'string' ? row.city : '',
    typicalPrice: asFinite(row.typical_price ?? row.typicalPrice),
    typicalCalories: asInt(row.typical_calories ?? row.typicalCalories),
    caloriesPerDollar: asFinite(row.calories_per_dollar ?? row.caloriesPerDollar),
    score,
    band: asBand(row.band, score) ?? bitterBand(score),
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count ?? row.sampleCount) ?? 0)),
  };
}

export function dishDetailFromRow(row: DishDetailRow | null | undefined): DishDetail | null {
  if (!row) return null;
  const item = typeof row.item_key === 'string' ? row.item_key : '';
  const restaurant = typeof row.restaurant_key === 'string' ? row.restaurant_key : '';
  if (!item || !restaurant) return null;
  const score = asFinite(row.score);
  const sampleCount = Math.max(0, Math.floor(asFinite(row.sample_count) ?? 0));
  const band = asBand(row.band, score);
  return {
    itemKey: item,
    itemName: typeof row.item_name === 'string' && row.item_name ? row.item_name : item,
    restaurantKey: restaurant,
    restaurantName:
      typeof row.restaurant_name === 'string' && row.restaurant_name
        ? row.restaurant_name
        : restaurant,
    cityKey: typeof row.city_key === 'string' ? row.city_key : '',
    city: typeof row.city === 'string' ? row.city : '',
    typicalPrice: asFinite(row.typical_price),
    typicalCalories: asInt(row.typical_calories),
    priceMin: asFinite(row.price_min),
    priceMax: asFinite(row.price_max),
    caloriesMin: asInt(row.calories_min),
    caloriesMax: asInt(row.calories_max),
    caloriesPerDollar: asFinite(row.calories_per_dollar),
    score,
    band,
    bandLabel: score == null ? null : bitterBandLabel(score),
    confidence: asConfidence(row.confidence, sampleCount),
    sampleCount,
    tasteAvg: asFinite(row.taste_avg),
    qualityAvg: asFinite(row.quality_avg),
    portionAvg: asFinite(row.portion_avg),
    wouldOrderAgainPct: asFinite(row.would_order_again_pct),
    ratingCount: Math.max(0, Math.floor(asFinite(row.rating_count) ?? 0)),
    priceHistory: asJsonArray(row.price_history)
      .map(asPriceWeek)
      .filter((week): week is DishPriceWeek => week != null),
    bitterHistory: asJsonArray(row.bitter_history)
      .map(asBitterWeek)
      .filter((week): week is DishBitterWeek => week != null),
    tags: asJsonArray(row.tags)
      .map(asTag)
      .filter((tag): tag is DishTagTally => tag != null),
    similarDishes: asJsonArray(row.similar_dishes)
      .map(asSimilar)
      .filter((hit): hit is DishSimilarHit => hit != null)
      .slice(0, DISH_DETAIL_SIMILAR_LIMIT),
  };
}

export function dishNamesClose(left: string, right: string): boolean {
  const a = itemKey(left);
  const b = itemKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length < 4 || b.length < 4) return false;
  return a.includes(b) || b.includes(a);
}

export function utcWeekStart(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.getUTCDay();
  const offset = day === 0 ? 6 : day - 1;
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - offset));
  return monday.toISOString().slice(0, 10);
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

function capByUser<T extends { userId: string; seenAt?: string; createdAt?: string }>(
  rows: T[],
  cap: number,
): T[] {
  const byUser = new Map<string, T[]>();
  for (const row of rows) {
    const list = byUser.get(row.userId) ?? [];
    list.push(row);
    byUser.set(row.userId, list);
  }
  const kept: T[] = [];
  for (const list of byUser.values()) {
    list.sort((left, right) => {
      const leftAt = left.seenAt ?? left.createdAt ?? '';
      const rightAt = right.seenAt ?? right.createdAt ?? '';
      return rightAt.localeCompare(leftAt);
    });
    kept.push(...list.slice(0, cap));
  }
  return kept;
}

function visibleSamples(
  samples: DishDetailSample[],
  city: string,
  restaurant: string,
  item: string,
): DishDetailSample[] {
  const cityMatch = cityKey(city);
  const restaurantMatch = restaurantKey(restaurant);
  const itemMatch = itemKey(item);
  return capByUser(
    samples.filter((sample) => {
      if (sample.hidden || sample.blocked) return false;
      if (cityKey(sample.city) !== cityMatch) return false;
      if (restaurantKey(sample.restaurantName) !== restaurantMatch) return false;
      return itemKey(sample.itemName) === itemMatch;
    }),
    BITTER_USER_RECEIPT_CAP,
  );
}

export function aggregateDishDetail(options: {
  city: string;
  restaurant: string;
  item: string;
  samples: DishDetailSample[];
  ratings: DishDetailRating[];
  tagVotes: DishDetailTagVote[];
  hideWhenEmpty?: boolean;
  bitterScore?: number | null;
  bitterBand?: BitterBand | null;
  bitterConfidence?: BitterConfidence | null;
  bitterHistory?: DishBitterWeek[];
  similarPool?: DishSimilarHit[];
}): DishDetail | null {
  const cityMatch = cityKey(options.city);
  const restaurantMatch = restaurantKey(options.restaurant);
  const itemMatch = itemKey(options.item);
  if (!cityMatch || !restaurantMatch || !itemMatch) return null;

  const rows = visibleSamples(options.samples, options.city, options.restaurant, options.item);
  const ratings = capByUser(
    options.ratings.filter((rating) => {
      if (rating.hidden || rating.blocked || rating.scoreExcluded) return false;
      return (
        rating.cityKey === cityMatch &&
        rating.restaurantKey === restaurantMatch &&
        rating.itemKey === itemMatch
      );
    }),
    BITTER_USER_RATING_CAP,
  );

  if (rows.length === 0 && ratings.length === 0 && (options.bitterScore == null || options.hideWhenEmpty)) {
    return null;
  }

  const prices = rows.map((row) => row.price).filter((price) => price > 0);
  const calories = rows
    .map((row) => row.calories)
    .filter((value): value is number => value != null && value >= 0);
  const typicalPrice = median(prices);
  const typicalCaloriesRaw = median(calories);
  const typicalCalories = typicalCaloriesRaw == null ? null : Math.round(typicalCaloriesRaw);
  const caloriesPerDollar =
    typicalPrice != null && typicalPrice > 0 && typicalCalories != null
      ? typicalCalories / typicalPrice
      : null;
  const sampleCount = Math.max(rows.length, ratings.length);
  const tasteValues = ratings.map((row) => row.taste).filter((value): value is number => value != null);
  const qualityValues = ratings
    .map((row) => row.quality)
    .filter((value): value is number => value != null);
  const portionValues = ratings
    .map((row) => row.portion)
    .filter((value): value is number => value != null);
  const again = ratings
    .map((row) => row.wouldOrderAgain)
    .filter((value): value is boolean => value != null);
  const weeks = new Map<string, number[]>();
  for (const row of rows) {
    if (!(row.price > 0)) continue;
    const week = utcWeekStart(row.seenAt);
    if (!week) continue;
    const list = weeks.get(week) ?? [];
    list.push(row.price);
    weeks.set(week, list);
  }
  const priceHistory = [...weeks.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .slice(-DISH_DETAIL_HISTORY_WEEKS)
    .map(([weekStart, values]) => ({
      weekStart,
      medianPrice: median(values),
      sampleCount: values.length,
    }));

  const tagMap = new Map<string, { up: Set<string>; down: Set<string> }>();
  for (const vote of options.tagVotes) {
    if (vote.hidden || vote.blocked) continue;
    if (restaurantKey(vote.restaurantName) !== restaurantMatch) continue;
    if (itemKey(vote.itemName) !== itemMatch) continue;
    const current = tagMap.get(vote.tag) ?? { up: new Set<string>(), down: new Set<string>() };
    if (vote.vote === 1) current.up.add(vote.userId);
    else current.down.add(vote.userId);
    tagMap.set(vote.tag, current);
  }
  const tags = [...tagMap.entries()]
    .map(([tag, votes]) => ({
      tag,
      upVotes: votes.up.size,
      downVotes: votes.down.size,
    }))
    .filter((row) => row.upVotes > 0 || row.downVotes > 0)
    .sort((left, right) => {
      const leftNet = left.upVotes - left.downVotes;
      const rightNet = right.upVotes - right.downVotes;
      if (rightNet !== leftNet) return rightNet - leftNet;
      if (right.upVotes !== left.upVotes) return right.upVotes - left.upVotes;
      return left.tag.localeCompare(right.tag);
    })
    .slice(0, DISH_DETAIL_TAG_LIMIT);

  const similarDishes = (options.similarPool ?? [])
    .filter((hit) => {
      if (hit.cityKey !== cityMatch) return false;
      if (hit.restaurantKey === restaurantMatch && hit.itemKey === itemMatch) return false;
      if (!dishNamesClose(hit.itemKey, itemMatch)) return false;
      if (hit.sampleCount < DISH_DETAIL_MIN_SAMPLES) return false;
      const cheaper =
        hit.typicalPrice != null && typicalPrice != null && hit.typicalPrice < typicalPrice;
      const betterValue =
        hit.caloriesPerDollar != null &&
        caloriesPerDollar != null &&
        hit.caloriesPerDollar > caloriesPerDollar;
      return cheaper || betterValue;
    })
    .sort((left, right) => {
      const leftValue = left.caloriesPerDollar;
      const rightValue = right.caloriesPerDollar;
      if (leftValue == null && rightValue != null) return 1;
      if (rightValue == null && leftValue != null) return -1;
      if (leftValue != null && rightValue != null && rightValue !== leftValue) {
        return rightValue - leftValue;
      }
      const leftPrice = left.typicalPrice ?? Number.POSITIVE_INFINITY;
      const rightPrice = right.typicalPrice ?? Number.POSITIVE_INFINITY;
      if (leftPrice !== rightPrice) return leftPrice - rightPrice;
      return left.restaurantKey.localeCompare(right.restaurantKey);
    })
    .slice(0, DISH_DETAIL_SIMILAR_LIMIT);

  const score = options.bitterScore ?? null;
  return {
    itemKey: itemMatch,
    itemName: mostCommon(rows.map((row) => row.itemName)) || options.item,
    restaurantKey: restaurantMatch,
    restaurantName: mostCommon(rows.map((row) => row.restaurantName)) || options.restaurant,
    cityKey: cityMatch,
    city: mostCommon(rows.map((row) => row.city)) || options.city,
    typicalPrice,
    typicalCalories,
    priceMin: prices.length ? Math.min(...prices) : null,
    priceMax: prices.length ? Math.max(...prices) : null,
    caloriesMin: calories.length ? Math.min(...calories) : null,
    caloriesMax: calories.length ? Math.max(...calories) : null,
    caloriesPerDollar,
    score,
    band: options.bitterBand ?? (score == null ? null : bitterBand(score)),
    bandLabel: score == null ? null : bitterBandLabel(score),
    confidence: options.bitterConfidence ?? (sampleCount > 0 ? bitterConfidence(sampleCount) : null),
    sampleCount,
    tasteAvg:
      tasteValues.length === 0
        ? null
        : Math.round((tasteValues.reduce((sum, value) => sum + value, 0) / tasteValues.length) * 10) /
          10,
    qualityAvg:
      qualityValues.length === 0
        ? null
        : Math.round(
            (qualityValues.reduce((sum, value) => sum + value, 0) / qualityValues.length) * 10,
          ) / 10,
    portionAvg:
      portionValues.length === 0
        ? null
        : Math.round(
            (portionValues.reduce((sum, value) => sum + value, 0) / portionValues.length) * 10,
          ) / 10,
    wouldOrderAgainPct:
      again.length === 0
        ? null
        : Math.round((100 * again.filter(Boolean).length) / again.length),
    ratingCount: ratings.length,
    priceHistory,
    bitterHistory: (options.bitterHistory ?? []).slice(-DISH_DETAIL_BITTER_WEEKS),
    tags,
    similarDishes,
  };
}

export function dishHasEnoughSamples(detail: DishDetail | null): boolean {
  return (detail?.sampleCount ?? 0) >= DISH_DETAIL_MIN_SAMPLES;
}

export function priceBarHeights(
  weeks: DishPriceWeek[],
  maxHeight: number,
): Array<{ weekStart: string; height: number; medianPrice: number | null }> {
  const prices = weeks
    .map((week) => week.medianPrice)
    .filter((price): price is number => price != null && price > 0);
  const peak = prices.length ? Math.max(...prices) : 0;
  return weeks.map((week) => ({
    weekStart: week.weekStart,
    medianPrice: week.medianPrice,
    height:
      week.medianPrice == null || peak <= 0
        ? Math.max(2, Math.round(maxHeight * 0.08))
        : Math.max(4, Math.round((week.medianPrice / peak) * maxHeight)),
  }));
}
