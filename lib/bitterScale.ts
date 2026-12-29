import { COLORS } from '@/constants/colors';

export const BITTER_WEIGHT_VALUE = 30;
export const BITTER_WEIGHT_TASTE = 25;
export const BITTER_WEIGHT_QUALITY = 20;
export const BITTER_WEIGHT_PORTION = 10;
export const BITTER_WEIGHT_WOULD_ORDER_AGAIN = 10;
export const BITTER_WEIGHT_CONSISTENCY = 5;

export const BITTER_PRIOR_WEIGHT = 8;
export const BITTER_CITY_SPARSE_MIN = 5;
export const BITTER_CONFIDENCE_MED_MIN = 5;
export const BITTER_CONFIDENCE_HIGH_MIN = 15;

export const BITTER_BAND_SWEET_MIN = 80;
export const BITTER_BAND_SOLID_MIN = 60;
export const BITTER_BAND_MEH_MIN = 40;

export const BITTER_COMPONENT_KEYS = [
  'value',
  'taste',
  'quality',
  'portion',
  'wouldOrderAgain',
  'consistency',
] as const;

export type BitterComponentKey = (typeof BITTER_COMPONENT_KEYS)[number];
export type BitterBand = 'sweet' | 'solid' | 'meh' | 'bitter';
export type BitterConfidence = 'low' | 'med' | 'high';

export interface BitterComponents {
  value: number | null;
  taste: number | null;
  quality: number | null;
  portion: number | null;
  wouldOrderAgain: number | null;
  consistency: number | null;
}

export interface BitterScore {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  itemKey: string | null;
  score: number;
  rawScore: number;
  band: BitterBand;
  bandLabel: string;
  confidence: BitterConfidence;
  sampleCount: number;
  components: BitterComponents;
}

export interface BitterScoreRow {
  restaurant_key?: unknown;
  city_key?: unknown;
  restaurant_name?: unknown;
  city?: unknown;
  item_key?: unknown;
  score?: unknown;
  raw_score?: unknown;
  band?: unknown;
  confidence?: unknown;
  sample_count?: unknown;
  value_score?: unknown;
  taste_score?: unknown;
  quality_score?: unknown;
  portion_score?: unknown;
  would_order_again_score?: unknown;
  consistency_score?: unknown;
}

const COMPONENT_WEIGHTS: Record<BitterComponentKey, number> = {
  value: BITTER_WEIGHT_VALUE,
  taste: BITTER_WEIGHT_TASTE,
  quality: BITTER_WEIGHT_QUALITY,
  portion: BITTER_WEIGHT_PORTION,
  wouldOrderAgain: BITTER_WEIGHT_WOULD_ORDER_AGAIN,
  consistency: BITTER_WEIGHT_CONSISTENCY,
};

const BAND_LABELS: Record<BitterBand, string> = {
  sweet: 'Sweet deal',
  solid: 'Solid',
  meh: 'Meh',
  bitter: 'Bitter - avoid',
};

function asFinite(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function clampScore(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function roundScore(value: number): number {
  return Math.round(clampScore(value) * 10) / 10;
}

/** Map a 1–5 meal rating onto 0–100. */
export function scaleRatingToHundred(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  if (value < 1 || value > 5) return null;
  return ((value - 1) / 4) * 100;
}

/**
 * Percentile of `value` among `peers` in the same city, 0–100.
 * A lone sample sits at 50. Ties share the midrank.
 */
export function percentileWithinCity(value: number, peers: number[]): number | null {
  if (!Number.isFinite(value) || peers.length === 0) return null;
  if (peers.length === 1) return 50;
  const below = peers.filter((peer) => peer < value).length;
  const equal = peers.filter((peer) => peer === value).length;
  return (100 * (below + 0.5 * Math.max(equal - 1, 0))) / (peers.length - 1);
}

export function sampleStdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/**
 * Lower spread of value and taste observations yields a higher score.
 * Needs at least two observations. Stddev of 50 on a 0–100 scale maps to 0.
 */
export function consistencyScore(valueSamples: number[], tasteSamples: number[]): number | null {
  const spread = sampleStdDev([...valueSamples, ...tasteSamples]);
  if (spread == null) return null;
  return clampScore(100 - 2 * spread);
}

export function renormalizeBitterScore(components: BitterComponents): number | null {
  let weighted = 0;
  let weightSum = 0;
  for (const key of BITTER_COMPONENT_KEYS) {
    const value = components[key];
    if (value == null || !Number.isFinite(value)) continue;
    weighted += clampScore(value) * COMPONENT_WEIGHTS[key];
    weightSum += COMPONENT_WEIGHTS[key];
  }
  if (weightSum === 0) return null;
  return weighted / weightSum;
}

export function shrinkTowardMean(
  rawScore: number,
  sampleCount: number,
  priorMean: number,
  priorWeight: number = BITTER_PRIOR_WEIGHT,
): number {
  const n = Math.max(0, sampleCount);
  const m = Math.max(0, priorWeight);
  if (n + m === 0) return rawScore;
  return (n * rawScore + m * priorMean) / (n + m);
}

export function cityPriorMean(
  cityScores: number[],
  globalScores: number[],
  sparseMin: number = BITTER_CITY_SPARSE_MIN,
): number | null {
  const city = cityScores.filter((score) => Number.isFinite(score));
  const global = globalScores.filter((score) => Number.isFinite(score));
  const source = city.length >= sparseMin ? city : global.length > 0 ? global : city;
  if (source.length === 0) return null;
  return source.reduce((sum, score) => sum + score, 0) / source.length;
}

export function bitterConfidence(sampleCount: number): BitterConfidence {
  if (sampleCount >= BITTER_CONFIDENCE_HIGH_MIN) return 'high';
  if (sampleCount >= BITTER_CONFIDENCE_MED_MIN) return 'med';
  return 'low';
}

export function bitterBand(score: number): BitterBand {
  if (score >= BITTER_BAND_SWEET_MIN) return 'sweet';
  if (score >= BITTER_BAND_SOLID_MIN) return 'solid';
  if (score >= BITTER_BAND_MEH_MIN) return 'meh';
  return 'bitter';
}

export function bitterBandLabel(score: number): string {
  return BAND_LABELS[bitterBand(score)];
}

export function isStandoutBitterBand(band: BitterBand): boolean {
  return band === 'sweet' || band === 'bitter';
}

export function bitterBandColor(score: number): string {
  const band = bitterBand(score);
  if (band === 'sweet') return COLORS.bitterSweet;
  if (band === 'solid') return COLORS.bitterSolid;
  if (band === 'meh') return COLORS.bitterMeh;
  return COLORS.bitterAvoid;
}

export function formatBitterScore(score: number): string {
  return String(Math.round(score));
}

export function formatBitterConfidence(confidence: BitterConfidence): string {
  if (confidence === 'high') return 'High confidence';
  if (confidence === 'med') return 'Medium confidence';
  return 'Low confidence';
}

export function bitterAccessibilityLabel(score: BitterScore): string {
  return `Score ${formatBitterScore(score.score)} out of 100, ${score.bandLabel}, ${formatBitterConfidence(score.confidence)}`;
}

export function emptyBitterComponents(): BitterComponents {
  return {
    value: null,
    taste: null,
    quality: null,
    portion: null,
    wouldOrderAgain: null,
    consistency: null,
  };
}

export function bitterScoreFromRow(row: BitterScoreRow | null | undefined): BitterScore | null {
  if (!row) return null;
  const score = asFinite(row.score);
  const restaurantKey = typeof row.restaurant_key === 'string' ? row.restaurant_key : '';
  if (score == null || !restaurantKey) return null;
  const confidenceRaw = typeof row.confidence === 'string' ? row.confidence : 'low';
  const confidence: BitterConfidence =
    confidenceRaw === 'high' || confidenceRaw === 'med' ? confidenceRaw : 'low';
  const rounded = roundScore(score);
  return {
    restaurantKey,
    cityKey: typeof row.city_key === 'string' ? row.city_key : '',
    restaurantName: typeof row.restaurant_name === 'string' ? row.restaurant_name : restaurantKey,
    city: typeof row.city === 'string' ? row.city : '',
    itemKey: typeof row.item_key === 'string' && row.item_key ? row.item_key : null,
    score: rounded,
    rawScore: asFinite(row.raw_score) ?? rounded,
    band: bitterBand(rounded),
    bandLabel: bitterBandLabel(rounded),
    confidence,
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count) ?? 0)),
    components: {
      value: asFinite(row.value_score),
      taste: asFinite(row.taste_score),
      quality: asFinite(row.quality_score),
      portion: asFinite(row.portion_score),
      wouldOrderAgain: asFinite(row.would_order_again_score),
      consistency: asFinite(row.consistency_score),
    },
  };
}

export interface BitterComputeInput {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  itemKey?: string | null;
  valuePercentile: number | null;
  avgTaste: number | null;
  avgQuality: number | null;
  avgPortion: number | null;
  wouldOrderAgainPct: number | null;
  valueSamples: number[];
  tasteSamples: number[];
  sampleCount: number;
}

export function computeRawBitterScore(input: BitterComputeInput): {
  rawScore: number;
  components: BitterComponents;
} | null {
  const components: BitterComponents = {
    value: input.valuePercentile,
    taste: scaleRatingToHundred(input.avgTaste),
    quality: scaleRatingToHundred(input.avgQuality),
    portion: scaleRatingToHundred(input.avgPortion),
    wouldOrderAgain: input.wouldOrderAgainPct,
    consistency: consistencyScore(input.valueSamples, input.tasteSamples),
  };
  const rawScore = renormalizeBitterScore(components);
  if (rawScore == null) return null;
  return { rawScore, components };
}

export function finalizeBitterScore(
  input: BitterComputeInput,
  rawScore: number,
  components: BitterComponents,
  priorMean: number | null,
): BitterScore {
  const shrunk =
    priorMean == null
      ? rawScore
      : shrinkTowardMean(rawScore, input.sampleCount, priorMean, BITTER_PRIOR_WEIGHT);
  const score = roundScore(shrunk);
  return {
    restaurantKey: input.restaurantKey,
    cityKey: input.cityKey,
    restaurantName: input.restaurantName,
    city: input.city,
    itemKey: input.itemKey ?? null,
    score,
    rawScore: roundScore(rawScore),
    band: bitterBand(score),
    bandLabel: bitterBandLabel(score),
    confidence: bitterConfidence(input.sampleCount),
    sampleCount: input.sampleCount,
    components: {
      value: components.value == null ? null : roundScore(components.value),
      taste: components.taste == null ? null : roundScore(components.taste),
      quality: components.quality == null ? null : roundScore(components.quality),
      portion: components.portion == null ? null : roundScore(components.portion),
      wouldOrderAgain:
        components.wouldOrderAgain == null ? null : roundScore(components.wouldOrderAgain),
      consistency: components.consistency == null ? null : roundScore(components.consistency),
    },
  };
}
