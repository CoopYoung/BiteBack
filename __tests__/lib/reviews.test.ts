import {
  formatReviewSummary,
  parseRating,
  restaurantKey,
  summarizeReviews,
} from '@/lib/reviews';

describe('restaurant reviews', () => {
  it('collapses a restaurant name into one key', () => {
    expect(restaurantKey('  Taco   Bell ')).toBe('taco bell');
    expect(restaurantKey('   ')).toBe('');
  });

  it('accepts only whole-number ratings from 1 to 5', () => {
    expect(parseRating(4)).toBe(4);
    expect(parseRating(0)).toBeNull();
    expect(parseRating(6)).toBeNull();
    expect(parseRating(4.5)).toBeNull();
  });

  it('averages ratings and notes when the sample hit the cap', () => {
    const summary = summarizeReviews([5, 4, 4], false);
    expect(summary).toEqual({ count: 3, averageRating: 4.3, capped: false });
    expect(formatReviewSummary(summary)).toBe('4.3 · 3 reviews.');
    expect(formatReviewSummary({ count: 0, averageRating: null, capped: false })).toBe(
      'No reviews yet. Be the first.'
    );
    expect(formatReviewSummary(summarizeReviews([5], true))).toContain('Latest 1 ratings');
  });
});
