import { cityKey } from '@/lib/restaurantKeys';
import {
  BITTER_BAND_SOLID_MIN,
  BITTER_CONFIDENCE_MED_MIN,
  bitterBand,
  type BitterBand,
  type BitterConfidence,
  type BitterScore,
} from '@/lib/bitterScale';

/** Minimum samples before a Go now row is shown. Matches medium confidence. */
export const DISCOVER_GO_NOW_MIN_SAMPLES = BITTER_CONFIDENCE_MED_MIN;
/** Solid or Sweet. */
export const DISCOVER_GO_NOW_MIN_SCORE = BITTER_BAND_SOLID_MIN;

/** Hidden gems need a little evidence, then stay below the high-volume cap. */
export const DISCOVER_HIDDEN_GEM_MIN_SAMPLES = 2;
export const DISCOVER_HIDDEN_GEM_MAX_SAMPLES = 7;
export const DISCOVER_HIDDEN_GEM_MIN_SCORE = BITTER_BAND_SOLID_MIN;
export const DISCOVER_HIDDEN_GEM_MAX_REVIEWS = 4;

export const DISCOVER_SLIPPING_MIN_SAMPLES = BITTER_CONFIDENCE_MED_MIN;
export const DISCOVER_SLIPPING_LOOKBACK_WEEKS = 4;
export const DISCOVER_SLIPPING_MIN_DROP = 1;

export const DISCOVER_AVOID_MIN_SAMPLES = BITTER_CONFIDENCE_MED_MIN;

export const DISCOVER_LIST_LIMIT = 20;
export const DISCOVER_SEARCH_PAGE_SIZE = 20;
export const DISCOVER_SPARKLINE_WEEKS = 8;
export const DISCOVER_SHARE_TOP_N = 5;

export const DISCOVER_LISTS = ['go_now', 'hidden_gems', 'slipping', 'avoid'] as const;
export type DiscoverListKind = (typeof DISCOVER_LISTS)[number];

export interface DiscoverRestaurant {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  score: number;
  band: BitterBand;
  confidence: BitterConfidence;
  sampleCount: number;
  reviewCount: number;
  scoreDelta: number | null;
  sparkline: Array<number | null>;
}

export interface DiscoverCity {
  cityKey: string;
  city: string;
}

export interface BitterWeekSnapshot {
  restaurantKey: string;
  cityKey: string;
  weekStart: string;
  score: number;
  band: BitterBand;
  sampleCount: number;
}

export interface DiscoverClassifyInput {
  score: number;
  confidence: BitterConfidence;
  sampleCount: number;
  reviewCount: number;
  band?: BitterBand;
  scoreFourWeeksAgo?: number | null;
}

/** Monday of the UTC week that contains `at`. */
export function utcWeekStart(at: Date = new Date()): string {
  const utc = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const day = utc.getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + mondayOffset);
  return utc.toISOString().slice(0, 10);
}

export function shiftUtcWeek(weekStart: string, weeks: number): string {
  const [year, month, day] = weekStart.split('-').map((part) => Number(part));
  const utc = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  utc.setUTCDate(utc.getUTCDate() + weeks * 7);
  return utc.toISOString().slice(0, 10);
}

export function sparklineWeekStarts(
  weeks: number = DISCOVER_SPARKLINE_WEEKS,
  at: Date = new Date(),
): string[] {
  const current = utcWeekStart(at);
  const starts: string[] = [];
  for (let index = weeks - 1; index >= 0; index -= 1) {
    starts.push(shiftUtcWeek(current, -index));
  }
  return starts;
}

export function sparklineFromSnapshots(
  snapshots: BitterWeekSnapshot[],
  restaurant: string,
  city: string,
  at: Date = new Date(),
): Array<number | null> {
  const key = `${restaurant}|${city}`;
  const byWeek = new Map<string, number>();
  for (const row of snapshots) {
    if (`${row.restaurantKey}|${row.cityKey}` !== key) continue;
    byWeek.set(row.weekStart, row.score);
  }
  return sparklineWeekStarts(DISCOVER_SPARKLINE_WEEKS, at).map((week) => byWeek.get(week) ?? null);
}

function hasMedOrHighConfidence(confidence: BitterConfidence, sampleCount: number): boolean {
  return (
    (confidence === 'med' || confidence === 'high') && sampleCount >= BITTER_CONFIDENCE_MED_MIN
  );
}

export function isGoNow(input: DiscoverClassifyInput): boolean {
  return (
    input.score >= DISCOVER_GO_NOW_MIN_SCORE &&
    input.sampleCount >= DISCOVER_GO_NOW_MIN_SAMPLES &&
    hasMedOrHighConfidence(input.confidence, input.sampleCount)
  );
}

export function isHiddenGem(input: DiscoverClassifyInput): boolean {
  if (input.score < DISCOVER_HIDDEN_GEM_MIN_SCORE) return false;
  if (input.sampleCount < DISCOVER_HIDDEN_GEM_MIN_SAMPLES) return false;
  const lowReceipts = input.sampleCount <= DISCOVER_HIDDEN_GEM_MAX_SAMPLES;
  const lowReviews = input.reviewCount <= DISCOVER_HIDDEN_GEM_MAX_REVIEWS;
  return lowReceipts && lowReviews;
}

export function slippingDrop(input: DiscoverClassifyInput): number | null {
  if (input.sampleCount < DISCOVER_SLIPPING_MIN_SAMPLES) return null;
  if (input.scoreFourWeeksAgo == null || !Number.isFinite(input.scoreFourWeeksAgo)) return null;
  const drop = input.scoreFourWeeksAgo - input.score;
  if (drop < DISCOVER_SLIPPING_MIN_DROP) return null;
  return drop;
}

export function isSlipping(input: DiscoverClassifyInput): boolean {
  return slippingDrop(input) != null;
}

export function isAvoid(input: DiscoverClassifyInput): boolean {
  const band = input.band ?? bitterBand(input.score);
  return (
    band === 'bitter' &&
    input.sampleCount >= DISCOVER_AVOID_MIN_SAMPLES &&
    hasMedOrHighConfidence(input.confidence, input.sampleCount)
  );
}

export function classifyDiscoverList(
  kind: DiscoverListKind,
  input: DiscoverClassifyInput,
): boolean {
  if (kind === 'go_now') return isGoNow(input);
  if (kind === 'hidden_gems') return isHiddenGem(input);
  if (kind === 'slipping') return isSlipping(input);
  return isAvoid(input);
}

export function sortDiscoverList(
  kind: DiscoverListKind,
  rows: DiscoverRestaurant[],
): DiscoverRestaurant[] {
  const copy = [...rows];
  if (kind === 'slipping') {
    copy.sort((left, right) => {
      const leftDrop = left.scoreDelta ?? 0;
      const rightDrop = right.scoreDelta ?? 0;
      if (rightDrop !== leftDrop) return rightDrop - leftDrop;
      return left.restaurantName.localeCompare(right.restaurantName);
    });
    return copy;
  }
  if (kind === 'avoid') {
    copy.sort((left, right) => {
      if (left.score !== right.score) return left.score - right.score;
      return left.restaurantName.localeCompare(right.restaurantName);
    });
    return copy;
  }
  copy.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    return left.restaurantName.localeCompare(right.restaurantName);
  });
  return copy;
}

export function discoverRowFromScore(
  score: BitterScore,
  extras: {
    reviewCount: number;
    scoreFourWeeksAgo?: number | null;
    sparkline?: Array<number | null>;
  },
): DiscoverRestaurant {
  const drop =
    extras.scoreFourWeeksAgo == null ? null : extras.scoreFourWeeksAgo - score.score;
  return {
    restaurantKey: score.restaurantKey,
    cityKey: score.cityKey,
    restaurantName: score.restaurantName,
    city: score.city,
    score: score.score,
    band: score.band,
    confidence: score.confidence,
    sampleCount: score.sampleCount,
    reviewCount: extras.reviewCount,
    scoreDelta: drop,
    sparkline: extras.sparkline ?? Array.from({ length: DISCOVER_SPARKLINE_WEEKS }, () => null),
  };
}

export function buildDiscoverLists(
  scores: BitterScore[],
  options: {
    city?: string | null;
    reviewCounts?: Map<string, number>;
    snapshots?: BitterWeekSnapshot[];
    at?: Date;
  } = {},
): Record<DiscoverListKind, DiscoverRestaurant[]> {
  const cityMatch = cityKey(options.city);
  const at = options.at ?? new Date();
  const lookback = shiftUtcWeek(utcWeekStart(at), -DISCOVER_SLIPPING_LOOKBACK_WEEKS);
  const snapshots = options.snapshots ?? [];
  const lists: Record<DiscoverListKind, DiscoverRestaurant[]> = {
    go_now: [],
    hidden_gems: [],
    slipping: [],
    avoid: [],
  };

  for (const score of scores) {
    if (cityMatch && score.cityKey !== cityMatch) continue;
    const reviewCount =
      options.reviewCounts?.get(`${score.restaurantKey}|${score.cityKey}`) ?? 0;
    const past = snapshots.find(
      (row) =>
        row.restaurantKey === score.restaurantKey &&
        row.cityKey === score.cityKey &&
        row.weekStart === lookback,
    );
    const row = discoverRowFromScore(score, {
      reviewCount,
      scoreFourWeeksAgo: past?.score ?? null,
      sparkline: sparklineFromSnapshots(snapshots, score.restaurantKey, score.cityKey, at),
    });
    const input: DiscoverClassifyInput = {
      score: score.score,
      confidence: score.confidence,
      sampleCount: score.sampleCount,
      reviewCount,
      band: score.band,
      scoreFourWeeksAgo: past?.score ?? null,
    };
    for (const kind of DISCOVER_LISTS) {
      if (classifyDiscoverList(kind, input)) lists[kind].push(row);
    }
  }

  const goNow = sortDiscoverList('go_now', lists.go_now).slice(0, DISCOVER_LIST_LIMIT);
  const goNowKeys = new Set(goNow.map((row) => `${row.restaurantKey}|${row.cityKey}`));
  const hiddenGems = sortDiscoverList('hidden_gems', lists.hidden_gems)
    .filter((row) => !goNowKeys.has(`${row.restaurantKey}|${row.cityKey}`))
    .slice(0, DISCOVER_LIST_LIMIT);

  return {
    go_now: goNow,
    hidden_gems: hiddenGems,
    slipping: sortDiscoverList('slipping', lists.slipping).slice(0, DISCOVER_LIST_LIMIT),
    avoid: sortDiscoverList('avoid', lists.avoid).slice(0, DISCOVER_LIST_LIMIT),
  };
}

export function discoverShareText(city: string, rows: DiscoverRestaurant[]): string {
  const heading = city.trim() ? `BiteBack Go now in ${city.trim()}` : 'BiteBack Go now';
  if (rows.length === 0) return `${heading}\nNo Go now restaurants yet.`;
  const lines = rows.slice(0, DISCOVER_SHARE_TOP_N).map((row, index) => {
    return `${index + 1}. ${row.restaurantName}, ${Math.round(row.score)}`;
  });
  return [heading, ...lines].join('\n');
}

export function normalizeDiscoverSearch(query: string | undefined): string {
  return (query ?? '').trim().slice(0, 80);
}
