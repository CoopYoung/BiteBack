import {
  cityPriorMean,
  computeRawBitterScore,
  finalizeBitterScore,
  percentileWithinCity,
  type BitterScore,
} from '@/lib/bitterScale';
import { BITTER_USER_RATING_CAP, BITTER_USER_RECEIPT_CAP } from '@/lib/bitterWeights';
import { itemKey } from '@/lib/ratings';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';

export interface BitterReceiptSample {
  id: string;
  userId: string;
  restaurantName: string;
  city: string | null;
  total: number;
  caloriesPerDollar: number;
  weight?: number;
  createdAt?: string;
}

export interface BitterLineSample {
  receiptId: string;
  itemName: string;
  price: number;
  calories: number | null;
}

export interface BitterRatingSample {
  userId: string;
  restaurantKey: string;
  cityKey: string;
  itemKey: string | null;
  taste: number | null;
  quality: number | null;
  portion: number | null;
  wouldOrderAgain: boolean | null;
  weight?: number;
  createdAt?: string;
  excluded?: boolean;
}

interface GroupMeta {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  itemKey: string | null;
}

function sampleWeight(weight: number | undefined): number {
  return typeof weight === 'number' && Number.isFinite(weight) && weight > 0 ? weight : 1;
}

function weightedMean(pairs: Array<{ value: number; weight: number }>): number | null {
  let weighted = 0;
  let weightSum = 0;
  for (const pair of pairs) {
    weighted += pair.value * pair.weight;
    weightSum += pair.weight;
  }
  if (weightSum === 0) return null;
  return weighted / weightSum;
}

function capByUser<T extends { userId: string; weight: number; createdAt?: string; id?: string }>(
  rows: T[],
  cap: number,
  groupKeyFor: (row: T) => string,
): T[] {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const key = `${row.userId}|${groupKeyFor(row)}`;
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }
  const kept: T[] = [];
  for (const list of grouped.values()) {
    list.sort((left, right) => {
      if (right.weight !== left.weight) return right.weight - left.weight;
      const leftAt = left.createdAt ?? '';
      const rightAt = right.createdAt ?? '';
      if (leftAt !== rightAt) return leftAt < rightAt ? 1 : -1;
      return (left.id ?? '') < (right.id ?? '') ? -1 : 1;
    });
    kept.push(...list.slice(0, cap));
  }
  return kept;
}

function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts.entries()].sort((left, right) => {
    if (right[1] !== left[1]) return right[1] - left[1];
    return left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0;
  })[0]?.[0] ?? '';
}

function averageRating(
  ratings: BitterRatingSample[],
  pick: (rating: BitterRatingSample) => number | null,
): number | null {
  return weightedMean(
    ratings
      .map((rating) => {
        const value = pick(rating);
        return typeof value === 'number' ? { value, weight: sampleWeight(rating.weight) } : null;
      })
      .filter((row): row is { value: number; weight: number } => row != null),
  );
}

function wouldOrderAgainPct(ratings: BitterRatingSample[]): number | null {
  const answered = ratings.filter(
    (rating): rating is BitterRatingSample & { wouldOrderAgain: boolean } =>
      typeof rating.wouldOrderAgain === 'boolean',
  );
  if (answered.length === 0) return null;
  const yes = answered
    .filter((rating) => rating.wouldOrderAgain)
    .reduce((sum, rating) => sum + sampleWeight(rating.weight), 0);
  const total = answered.reduce((sum, rating) => sum + sampleWeight(rating.weight), 0);
  if (total === 0) return null;
  return (100 * yes) / total;
}

function groupKey(restaurant: string, city: string, item?: string | null): string {
  return item ? `${restaurant}|${city}|${item}` : `${restaurant}|${city}`;
}

/**
 * Build stored-style Bitter Scale rows from receipts, line items, and ratings.
 * Callers exclude hidden authors. Per-viewer blocks stay in live rating summaries.
 */
export function computeBitterScoreTables(input: {
  receipts: BitterReceiptSample[];
  lineItems: BitterLineSample[];
  ratings: BitterRatingSample[];
}): { restaurants: BitterScore[]; items: BitterScore[] } {
  const receipts = capByUser(
    input.receipts
      .filter((row) => row.total > 0 && row.caloriesPerDollar >= 0)
      .map((row) => ({ ...row, weight: sampleWeight(row.weight) })),
    BITTER_USER_RECEIPT_CAP,
    (row) => `${restaurantKey(row.restaurantName)}|${cityKey(row.city)}`,
  );
  const receiptById = new Map(receipts.map((row) => [row.id, row]));

  const restaurantGroups = new Map<
    string,
    GroupMeta & {
      values: number[];
      weighted: Array<{ value: number; weight: number }>;
      names: string[];
      cities: string[];
    }
  >();
  for (const receipt of receipts) {
    const rKey = restaurantKey(receipt.restaurantName);
    const cKey = cityKey(receipt.city);
    const key = groupKey(rKey, cKey);
    const existing = restaurantGroups.get(key);
    if (!existing) {
      restaurantGroups.set(key, {
        restaurantKey: rKey,
        cityKey: cKey,
        restaurantName: receipt.restaurantName,
        city: receipt.city ?? '',
        itemKey: null,
        values: [receipt.caloriesPerDollar],
        weighted: [{ value: receipt.caloriesPerDollar, weight: receipt.weight }],
        names: [receipt.restaurantName],
        cities: [receipt.city ?? ''],
      });
    } else {
      existing.values.push(receipt.caloriesPerDollar);
      existing.weighted.push({ value: receipt.caloriesPerDollar, weight: receipt.weight });
      existing.names.push(receipt.restaurantName);
      existing.cities.push(receipt.city ?? '');
    }
  }

  const itemGroups = new Map<
    string,
    GroupMeta & {
      values: number[];
      weighted: Array<{ value: number; weight: number }>;
      names: string[];
      cities: string[];
    }
  >();
  for (const line of input.lineItems) {
    const receipt = receiptById.get(line.receiptId);
    if (!receipt || !(line.price > 0) || line.calories == null || line.calories < 0) continue;
    const rKey = restaurantKey(receipt.restaurantName);
    const cKey = cityKey(receipt.city);
    const iKey = itemKey(line.itemName);
    if (!iKey) continue;
    const key = groupKey(rKey, cKey, iKey);
    const value = line.calories / line.price;
    const existing = itemGroups.get(key);
    if (!existing) {
      itemGroups.set(key, {
        restaurantKey: rKey,
        cityKey: cKey,
        restaurantName: receipt.restaurantName,
        city: receipt.city ?? '',
        itemKey: iKey,
        values: [value],
        weighted: [{ value, weight: receipt.weight }],
        names: [receipt.restaurantName],
        cities: [receipt.city ?? ''],
      });
    } else {
      existing.values.push(value);
      existing.weighted.push({ value, weight: receipt.weight });
      existing.names.push(receipt.restaurantName);
      existing.cities.push(receipt.city ?? '');
    }
  }

  const restaurantMeansByCity = new Map<string, number[]>();
  const restaurantSamplesByCity = new Map<string, number[]>();
  for (const group of restaurantGroups.values()) {
    const avg = weightedMean(group.weighted);
    if (avg == null) continue;
    const means = restaurantMeansByCity.get(group.cityKey) ?? [];
    means.push(avg);
    restaurantMeansByCity.set(group.cityKey, means);
    const samples = restaurantSamplesByCity.get(group.cityKey) ?? [];
    samples.push(...group.values);
    restaurantSamplesByCity.set(group.cityKey, samples);
  }

  const itemMeansByCity = new Map<string, number[]>();
  const itemSamplesByCity = new Map<string, number[]>();
  for (const group of itemGroups.values()) {
    const avg = weightedMean(group.weighted);
    if (avg == null) continue;
    const means = itemMeansByCity.get(group.cityKey) ?? [];
    means.push(avg);
    itemMeansByCity.set(group.cityKey, means);
    const samples = itemSamplesByCity.get(group.cityKey) ?? [];
    samples.push(...group.values);
    itemSamplesByCity.set(group.cityKey, samples);
  }

  const usableRatings = capByUser(
    input.ratings
      .filter((rating) => rating.excluded !== true)
      .map((rating) => ({ ...rating, weight: sampleWeight(rating.weight) })),
    BITTER_USER_RATING_CAP,
    (rating) => `${rating.restaurantKey}|${rating.cityKey}|${rating.itemKey ?? ''}`,
  );

  const ratingsByRestaurant = new Map<string, BitterRatingSample[]>();
  const ratingsByItem = new Map<string, BitterRatingSample[]>();
  for (const rating of usableRatings) {
    if (rating.itemKey) {
      const key = groupKey(rating.restaurantKey, rating.cityKey, rating.itemKey);
      const list = ratingsByItem.get(key) ?? [];
      list.push(rating);
      ratingsByItem.set(key, list);
    } else {
      const key = groupKey(rating.restaurantKey, rating.cityKey);
      const list = ratingsByRestaurant.get(key) ?? [];
      list.push(rating);
      ratingsByRestaurant.set(key, list);
    }
  }

  function finishGroups(
    groups: Map<
      string,
      GroupMeta & {
        values: number[];
        weighted: Array<{ value: number; weight: number }>;
        names: string[];
        cities: string[];
      }
    >,
    meansByCity: Map<string, number[]>,
    samplesByCity: Map<string, number[]>,
    ratingsByGroup: Map<string, BitterRatingSample[]>,
  ): BitterScore[] {
    const rawRows: Array<{
      input: Parameters<typeof computeRawBitterScore>[0];
      rawScore: number;
      components: NonNullable<ReturnType<typeof computeRawBitterScore>>['components'];
    }> = [];

    for (const group of groups.values()) {
      const avg = weightedMean(group.weighted);
      const peers = meansByCity.get(group.cityKey) ?? [];
      const valuePercentile = avg == null ? null : percentileWithinCity(avg, peers);
      const citySamples = samplesByCity.get(group.cityKey) ?? [];
      const valueSamples = group.values
        .map((value) => percentileWithinCity(value, citySamples))
        .filter((value): value is number => value != null);
      const ratings = ratingsByGroup.get(groupKey(group.restaurantKey, group.cityKey, group.itemKey)) ?? [];
      const tasteSamples = ratings
        .map((rating) => rating.taste)
        .filter((value): value is number => typeof value === 'number')
        .map((value) => ((value - 1) / 4) * 100);
      const computeInput = {
        restaurantKey: group.restaurantKey,
        cityKey: group.cityKey,
        restaurantName: mostCommon(group.names) || group.restaurantName,
        city: mostCommon(group.cities) || group.city,
        itemKey: group.itemKey,
        valuePercentile,
        avgTaste: averageRating(ratings, (rating) => rating.taste),
        avgQuality: averageRating(ratings, (rating) => rating.quality),
        avgPortion: averageRating(ratings, (rating) => rating.portion),
        wouldOrderAgainPct: wouldOrderAgainPct(ratings),
        valueSamples,
        tasteSamples,
        sampleCount: Math.max(group.values.length, ratings.length),
      };
      const raw = computeRawBitterScore(computeInput);
      if (!raw) continue;
      rawRows.push({ input: computeInput, rawScore: raw.rawScore, components: raw.components });
    }

    const globalRaw = rawRows.map((row) => row.rawScore);
    const rawByCity = new Map<string, number[]>();
    for (const row of rawRows) {
      const list = rawByCity.get(row.input.cityKey) ?? [];
      list.push(row.rawScore);
      rawByCity.set(row.input.cityKey, list);
    }

    return rawRows.map((row) =>
      finalizeBitterScore(
        row.input,
        row.rawScore,
        row.components,
        cityPriorMean(rawByCity.get(row.input.cityKey) ?? [], globalRaw),
      ),
    );
  }

  return {
    restaurants: finishGroups(
      restaurantGroups,
      restaurantMeansByCity,
      restaurantSamplesByCity,
      ratingsByRestaurant,
    ),
    items: finishGroups(itemGroups, itemMeansByCity, itemSamplesByCity, ratingsByItem),
  };
}
