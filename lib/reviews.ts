export const REVIEW_BODY_MAX = 500;
export const REVIEW_SUMMARY_LIMIT = 500;
export const REVIEW_LIST_LIMIT = 20;

export interface ReviewSummary {
  count: number;
  averageRating: number | null;
  capped: boolean;
}

export function restaurantKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function parseRating(value: number): number | null {
  if (!Number.isInteger(value) || value < 1 || value > 5) return null;
  return value;
}

export function summarizeReviews(ratings: number[], capped: boolean): ReviewSummary {
  const valid = ratings.filter((rating) => parseRating(rating) != null);
  if (valid.length === 0) {
    return { count: 0, averageRating: null, capped: false };
  }
  const total = valid.reduce((sum, rating) => sum + rating, 0);
  return {
    count: valid.length,
    averageRating: Math.round((total / valid.length) * 10) / 10,
    capped,
  };
}

export function formatReviewSummary(summary: ReviewSummary): string {
  if (summary.count === 0 || summary.averageRating == null) {
    return 'No reviews yet. Be the first.';
  }
  const noun = summary.count === 1 ? 'review' : 'reviews';
  const capNote = summary.capped ? ` Latest ${summary.count} ratings.` : '';
  return `${summary.averageRating.toFixed(1)} · ${summary.count} ${noun}.${capNote}`;
}
