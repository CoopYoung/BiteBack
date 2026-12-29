import { restaurantKey } from '@/lib/restaurantKeys';

export { restaurantKey };

export const REVIEW_BODY_MAX = 500;
export const REVIEW_LIST_LIMIT = 20;
export const REVIEW_LIST_MAX = 50;

export interface ReviewSummary {
  count: number;
  averageRating: number | null;
  capped: boolean;
  distribution?: Record<1 | 2 | 3 | 4 | 5, number>;
}

export interface ReviewSummaryRow {
  review_count?: unknown;
  average_rating?: unknown;
  rating_1?: unknown;
  rating_2?: unknown;
  rating_3?: unknown;
  rating_4?: unknown;
  rating_5?: unknown;
}

export function parseRating(value: number): number | null {
  if (!Number.isInteger(value) || value < 1 || value > 5) return null;
  return value;
}

function emptyDistribution(): Record<1 | 2 | 3 | 4 | 5, number> {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}

function asCount(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

export function emptyReviewSummary(): ReviewSummary {
  return { count: 0, averageRating: null, capped: false, distribution: emptyDistribution() };
}

/** Demo and tests still average a rating list. Live reads use the SQL summary. */
export function summarizeReviews(ratings: number[], capped: boolean): ReviewSummary {
  const valid = ratings.filter((rating) => parseRating(rating) != null);
  if (valid.length === 0) {
    return emptyReviewSummary();
  }
  const distribution = emptyDistribution();
  for (const rating of valid) {
    distribution[rating as 1 | 2 | 3 | 4 | 5] += 1;
  }
  const total = valid.reduce((sum, rating) => sum + rating, 0);
  return {
    count: valid.length,
    averageRating: Math.round((total / valid.length) * 10) / 10,
    capped,
    distribution,
  };
}

/** Map the SQL summary row onto the screen model. A missing row is empty. */
export function reviewSummaryFromRow(row: ReviewSummaryRow | null | undefined): ReviewSummary {
  if (!row) return emptyReviewSummary();
  const count = asCount(row.review_count);
  if (count === 0) return emptyReviewSummary();
  const average = typeof row.average_rating === 'number' ? row.average_rating : Number(row.average_rating);
  return {
    count,
    averageRating: Number.isFinite(average) ? Math.round(average * 10) / 10 : null,
    capped: false,
    distribution: {
      1: asCount(row.rating_1),
      2: asCount(row.rating_2),
      3: asCount(row.rating_3),
      4: asCount(row.rating_4),
      5: asCount(row.rating_5),
    },
  };
}

export function formatReviewSummary(summary: ReviewSummary): string {
  if (summary.count === 0 || summary.averageRating == null) {
    return 'No reviews yet. Be the first.';
  }
  const noun = summary.count === 1 ? 'review' : 'reviews';
  const capNote = summary.capped ? ` Latest ${summary.count} ratings.` : '';
  return `${summary.averageRating.toFixed(1)} average, ${summary.count} ${noun}.${capNote}`;
}
