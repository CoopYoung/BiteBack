import {
  formatReviewSummary,
  parseRating,
  restaurantKey,
  reviewSummaryFromRow,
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
    expect(summary).toEqual({
      count: 3,
      averageRating: 4.3,
      capped: false,
      distribution: { 1: 0, 2: 0, 3: 0, 4: 2, 5: 1 },
    });
    expect(formatReviewSummary(summary)).toBe('4.3 average, 3 reviews.');
    expect(formatReviewSummary({ count: 0, averageRating: null, capped: false })).toBe(
      'No reviews yet. Be the first.'
    );
    expect(formatReviewSummary(summarizeReviews([5], true))).toContain('Latest 1 ratings');
  });

  it('maps a SQL summary row onto the screen model', () => {
    expect(
      reviewSummaryFromRow({
        review_count: 2,
        average_rating: '4.0',
        rating_1: 0,
        rating_2: 0,
        rating_3: 1,
        rating_4: 0,
        rating_5: 1,
      }),
    ).toEqual({
      count: 2,
      averageRating: 4,
      capped: false,
      distribution: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 },
    });
  });
});

