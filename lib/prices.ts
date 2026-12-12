import { formatCurrency } from '@/lib/utils';

/** Week-to-week moves smaller than this are treated as flat. */
export const PRICE_TREND_STABLE_RATIO = 0.05;

/** A quoted price inside this band of the expected price is in line. */
export const PRICE_QUOTE_BAND = 0.05;

export const PRICE_HISTORY_WEEKS = 26;

export type TrendDirection = 'up' | 'down' | 'stable' | 'unknown';
export type PriceVerdict = 'below' | 'typical' | 'above' | 'unknown';

export interface PriceWeek {
  weekStart: string;
  averagePrice: number;
  sampleCount: number;
}

export interface PriceHistoryPoint {
  itemName: string;
  weekStart: string;
  averagePrice: number;
  sampleCount: number;
}

export interface MedianBaseline {
  itemName: string;
  averagePrice: number | null;
  medianPrice: number | null;
  sampleCount: number;
}

export interface PriceQuote {
  itemName: string;
  price: number;
}

export interface PriceTrend {
  scope: 'restaurant' | 'item';
  itemName: string | null;
  sampleCount: number;
  crowdAverage: number | null;
  recentAverage: number | null;
  previousAverage: number | null;
  changeRatio: number | null;
  direction: TrendDirection;
  predictedPrice: number | null;
  quotedPrice: number | null;
  versusTypicalRatio: number | null;
  verdict: PriceVerdict;
}

export function normalizeItemName(name: string): string {
  return name.trim().toLowerCase();
}

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

/** True when two week-start dates are exactly one week apart. */
export function areConsecutiveWeeks(earlier: string, later: string): boolean {
  const start = Date.parse(`${earlier.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${later.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  return end - start === 7 * 24 * 60 * 60 * 1000;
}

export function priceHistorySince(now: Date = new Date()): string {
  const since = new Date(now.getTime());
  since.setUTCDate(since.getUTCDate() - PRICE_HISTORY_WEEKS * 7);
  return since.toISOString().slice(0, 10);
}

export function weightedAverage(
  points: Array<{ price: number; weight: number }>
): number | null {
  let weight = 0;
  let total = 0;
  for (const point of points) {
    if (!(point.weight > 0) || !Number.isFinite(point.price)) continue;
    weight += point.weight;
    total += point.price * point.weight;
  }
  if (weight <= 0) return null;
  return total / weight;
}

export function rollupPriceWeeks(
  points: Array<{ weekStart: string; averagePrice: number; sampleCount: number }>
): PriceWeek[] {
  const buckets = new Map<string, { total: number; weight: number }>();
  for (const point of points) {
    if (!(point.sampleCount > 0) || !Number.isFinite(point.averagePrice)) continue;
    const current = buckets.get(point.weekStart) ?? { total: 0, weight: 0 };
    current.total += point.averagePrice * point.sampleCount;
    current.weight += point.sampleCount;
    buckets.set(point.weekStart, current);
  }

  return [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([weekStart, bucket]) => ({
      weekStart,
      averagePrice: bucket.total / bucket.weight,
      sampleCount: bucket.weight,
    }));
}

function crowdAverageFromMedians(medians: MedianBaseline[]): number | null {
  return weightedAverage(
    medians.map((median) => ({
      price: median.averagePrice ?? median.medianPrice ?? Number.NaN,
      weight: median.sampleCount,
    }))
  );
}

/**
 * Predict the next weekly price from the last two week buckets.
 * One week, or a previous price of zero, is not a trend.
 * The next price continues the last week-to-week slope and never goes below zero.
 * A move under PRICE_TREND_STABLE_RATIO keeps the latest weekly average.
 */
export function analyzePriceWeeks(
  weeks: Array<{ weekStart: string; averagePrice: number; sampleCount: number }>,
  medians: MedianBaseline[],
  quotedPrice?: number | null
): Omit<PriceTrend, 'scope' | 'itemName'> {
  const sorted = rollupPriceWeeks(weeks);
  const crowdAverage = weightedAverage(
    sorted.map((week) => ({ price: week.averagePrice, weight: week.sampleCount }))
  ) ?? crowdAverageFromMedians(medians);

  const weekSamples = sorted.reduce((sum, week) => sum + week.sampleCount, 0);
  const medianSamples = medians.reduce((sum, median) => sum + median.sampleCount, 0);
  const sampleCount = weekSamples > 0 ? weekSamples : medianSamples;

  let recentAverage: number | null = null;
  let previousAverage: number | null = null;
  let changeRatio: number | null = null;
  let direction: TrendDirection = 'unknown';
  let predictedPrice: number | null = null;

  if (sorted.length >= 1) {
    const last = sorted[sorted.length - 1];
    recentAverage = last.averagePrice;
    const previous = sorted.length >= 2 ? sorted[sorted.length - 2] : null;
    if (
      previous
      && areConsecutiveWeeks(previous.weekStart, last.weekStart)
      && previous.averagePrice > 0
    ) {
      previousAverage = previous.averagePrice;
      changeRatio = (last.averagePrice - previous.averagePrice) / previous.averagePrice;
      if (Math.abs(changeRatio) < PRICE_TREND_STABLE_RATIO) {
        direction = 'stable';
        predictedPrice = roundCurrency(last.averagePrice);
      } else {
        direction = changeRatio > 0 ? 'up' : 'down';
        const slope = last.averagePrice - previous.averagePrice;
        predictedPrice = roundCurrency(Math.max(0, last.averagePrice + slope));
      }
    }
  }

  const expected = predictedPrice ?? recentAverage ?? crowdAverage;
  const quoted =
    quotedPrice != null && Number.isFinite(quotedPrice) && quotedPrice >= 0
      ? quotedPrice
      : null;

  let versusTypicalRatio: number | null = null;
  let verdict: PriceVerdict = 'unknown';
  if (quoted != null && expected != null && expected > 0) {
    versusTypicalRatio = (quoted - expected) / expected;
    if (versusTypicalRatio < -PRICE_QUOTE_BAND) verdict = 'below';
    else if (versusTypicalRatio > PRICE_QUOTE_BAND) verdict = 'above';
    else verdict = 'typical';
  }

  return {
    sampleCount,
    crowdAverage: crowdAverage == null ? null : roundCurrency(crowdAverage),
    recentAverage: recentAverage == null ? null : roundCurrency(recentAverage),
    previousAverage: previousAverage == null ? null : roundCurrency(previousAverage),
    changeRatio,
    direction,
    predictedPrice,
    quotedPrice: quoted,
    versusTypicalRatio,
    verdict,
  };
}

export function buildRestaurantTrend(
  points: PriceHistoryPoint[],
  medians: MedianBaseline[]
): PriceTrend {
  return {
    scope: 'restaurant',
    itemName: null,
    ...analyzePriceWeeks(points, medians, null),
  };
}

export function buildItemTrends(
  points: PriceHistoryPoint[],
  medians: MedianBaseline[],
  quotes: PriceQuote[]
): PriceTrend[] {
  return quotes.map((quote) => {
    const key = normalizeItemName(quote.itemName);
    const itemPoints = points.filter((point) => normalizeItemName(point.itemName) === key);
    const itemMedians = medians.filter((median) => normalizeItemName(median.itemName) === key);
    return {
      scope: 'item',
      itemName: quote.itemName.trim(),
      ...analyzePriceWeeks(itemPoints, itemMedians, quote.price),
    };
  });
}

export function describePriceTrend(trend: PriceTrend): string {
  if (trend.direction === 'up' || trend.direction === 'down') {
    const percent = Math.abs(Math.round((trend.changeRatio ?? 0) * 100));
    const word = trend.direction === 'up' ? 'up' : 'down';
    const next =
      trend.predictedPrice == null
        ? ''
        : ` Next week about ${formatCurrency(trend.predictedPrice)}.`;
    return `Trending ${word} ${percent}%.${next}`;
  }

  if (trend.direction === 'stable' && trend.predictedPrice != null) {
    return `Holding steady around ${formatCurrency(trend.predictedPrice)}.`;
  }

  if (trend.crowdAverage != null) {
    return `Crowd average ${formatCurrency(trend.crowdAverage)} from ${trend.sampleCount} scans. Not enough weeks to predict a move.`;
  }

  return 'Not enough crowd scans to predict a price yet.';
}

export function describeQuote(trend: PriceTrend): string | null {
  if (trend.quotedPrice == null || trend.versusTypicalRatio == null || trend.verdict === 'unknown') {
    return null;
  }
  const percent = Math.abs(Math.round(trend.versusTypicalRatio * 100));
  if (trend.verdict === 'below') return `${percent}% under the expected price`;
  if (trend.verdict === 'above') return `${percent}% over the expected price`;
  return 'In line with the expected price';
}
