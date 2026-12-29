export const MEAL_RATING_NOTE_MAX = 280;
export const MEAL_RATING_MIN = 1;
export const MEAL_RATING_MAX = 5;

export interface MealRating {
  id: string;
  user_id: string;
  receipt_id: string;
  line_item_id: string | null;
  restaurant_key: string;
  city_key: string;
  item_key: string | null;
  taste: number | null;
  quality: number | null;
  portion: number | null;
  would_order_again: boolean | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface MealRatingInput {
  taste?: number | null;
  quality?: number | null;
  portion?: number | null;
  wouldOrderAgain?: boolean | null;
  note?: string | null;
}

export interface RatingSummary {
  count: number;
  avgTaste: number | null;
  avgQuality: number | null;
  avgPortion: number | null;
  wouldOrderAgainPct: number | null;
  lastRatedAt: string | null;
}

export interface ItemRatingSummary extends RatingSummary {
  itemKey: string;
}

export interface RatingSummaryRow {
  rating_count?: unknown;
  avg_taste?: unknown;
  avg_quality?: unknown;
  avg_portion?: unknown;
  would_order_again_pct?: unknown;
  last_rated_at?: unknown;
  item_key?: unknown;
}

/** Crowd-price item identity: trim and lowercase. */
export function itemKey(name: string): string {
  return name.trim().toLowerCase();
}

export function parseDimension(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed < MEAL_RATING_MIN || parsed > MEAL_RATING_MAX) {
    return null;
  }
  return parsed;
}

export function parseNote(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  return trimmed;
}

export function hasRatingDimension(input: MealRatingInput): boolean {
  return (
    parseDimension(input.taste) != null ||
    parseDimension(input.quality) != null ||
    parseDimension(input.portion) != null
  );
}

function asCount(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

function asAverage(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function emptyRatingSummary(): RatingSummary {
  return {
    count: 0,
    avgTaste: null,
    avgQuality: null,
    avgPortion: null,
    wouldOrderAgainPct: null,
    lastRatedAt: null,
  };
}

export function ratingSummaryFromRow(row: RatingSummaryRow | null | undefined): RatingSummary {
  if (!row) return emptyRatingSummary();
  return {
    count: asCount(row.rating_count),
    avgTaste: asAverage(row.avg_taste),
    avgQuality: asAverage(row.avg_quality),
    avgPortion: asAverage(row.avg_portion),
    wouldOrderAgainPct: asAverage(row.would_order_again_pct),
    lastRatedAt: typeof row.last_rated_at === 'string' ? row.last_rated_at : null,
  };
}

export function itemRatingSummaryFromRow(row: RatingSummaryRow): ItemRatingSummary | null {
  const key = typeof row.item_key === 'string' ? row.item_key : '';
  if (!key) return null;
  return { itemKey: key, ...ratingSummaryFromRow(row) };
}

export function formatRatingChip(label: string, value: number | null): string | null {
  if (value == null) return null;
  return `${label} ${value.toFixed(1)}`;
}

export function formatWouldOrderAgain(pct: number | null): string | null {
  if (pct == null) return null;
  return `${Math.round(pct)}% would order again`;
}

export function formatRatingCount(count: number): string {
  return count === 1 ? '1 rating' : `${count} ratings`;
}

/** Average the non-null scores for one dimension. */
export function averageDimension(values: Array<number | null | undefined>): number | null {
  const scored = values.filter((value): value is number => typeof value === 'number');
  if (scored.length === 0) return null;
  const sum = scored.reduce((total, value) => total + value, 0);
  return Math.round((sum / scored.length) * 10) / 10;
}

export function wouldOrderAgainPercent(values: Array<boolean | null | undefined>): number | null {
  const answered = values.filter((value): value is boolean => typeof value === 'boolean');
  if (answered.length === 0) return null;
  const yes = answered.filter(Boolean).length;
  return Math.round((100 * yes) / answered.length);
}

export function summarizeMealRatings(
  rows: Array<Pick<MealRating, 'taste' | 'quality' | 'portion' | 'would_order_again' | 'updated_at'>>,
): RatingSummary {
  if (rows.length === 0) return emptyRatingSummary();
  const lastRatedAt = rows.reduce<string | null>((latest, row) => {
    if (!latest || row.updated_at > latest) return row.updated_at;
    return latest;
  }, null);
  return {
    count: rows.length,
    avgTaste: averageDimension(rows.map((row) => row.taste)),
    avgQuality: averageDimension(rows.map((row) => row.quality)),
    avgPortion: averageDimension(rows.map((row) => row.portion)),
    wouldOrderAgainPct: wouldOrderAgainPercent(rows.map((row) => row.would_order_again)),
    lastRatedAt,
  };
}
