import {
  averageDimension,
  emptyRatingSummary,
  formatRatingChip,
  formatWouldOrderAgain,
  hasRatingDimension,
  itemKey,
  parseDimension,
  ratingSummaryFromRow,
  summarizeMealRatings,
  wouldOrderAgainPercent,
} from '@/lib/ratings';

describe('meal rating helpers', () => {
  it('normalizes item names the same way crowd prices do', () => {
    expect(itemKey('  Chicken Taco ')).toBe('chicken taco');
  });

  it('accepts 1 to 5 and rejects other scores', () => {
    expect(parseDimension(4)).toBe(4);
    expect(parseDimension(0)).toBeNull();
    expect(parseDimension(6)).toBeNull();
    expect(hasRatingDimension({ taste: 3 })).toBe(true);
    expect(hasRatingDimension({ wouldOrderAgain: true })).toBe(false);
  });

  it('averages only scored dimensions and would-order-again answers', () => {
    expect(averageDimension([5, null, 4])).toBe(4.5);
    expect(wouldOrderAgainPercent([true, false, null])).toBe(50);
    expect(
      summarizeMealRatings([
        {
          taste: 5,
          quality: 4,
          portion: null,
          would_order_again: true,
          updated_at: '2026-12-10T00:00:00.000Z',
        },
        {
          taste: 4,
          quality: null,
          portion: 3,
          would_order_again: false,
          updated_at: '2026-12-11T00:00:00.000Z',
        },
      ]),
    ).toEqual({
      count: 2,
      avgTaste: 4.5,
      avgQuality: 4,
      avgPortion: 3,
      wouldOrderAgainPct: 50,
      lastRatedAt: '2026-12-11T00:00:00.000Z',
    });
  });

  it('reads a summary row and formats chips', () => {
    expect(ratingSummaryFromRow(null)).toEqual(emptyRatingSummary());
    expect(
      ratingSummaryFromRow({
        rating_count: 2,
        avg_taste: '4.5',
        avg_quality: 4,
        avg_portion: null,
        would_order_again_pct: 100,
        last_rated_at: '2026-12-11T00:00:00.000Z',
      }).avgTaste,
    ).toBe(4.5);
    expect(formatRatingChip('Taste', 4.5)).toBe('Taste 4.5');
    expect(formatWouldOrderAgain(80)).toBe('80% would order again');
  });
});
