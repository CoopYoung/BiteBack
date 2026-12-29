import { formatCaloriesPerDollar, formatMealStats } from '@/lib/utils';
import { nestedRadius, THEME } from '@/constants/colors';

describe('shared formatters and tokens', () => {
  it('formats calories per dollar and meal stats one way', () => {
    expect(formatCaloriesPerDollar(180)).toBe('180 cal/$');
    expect(formatMealStats(1440, 8)).toBe('1440 cal, $8.00');
  });

  it('keeps nested corners inside the outer radius', () => {
    expect(nestedRadius(THEME.borderRadius.lg, THEME.spacing.sm)).toBe(8);
    expect(THEME.spacing.xxxl).toBe(80);
  });
});
