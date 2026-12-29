import {
  USDA_ESTIMATE_FULL,
  calorieSourceFromLookup,
  calorieSourceLabel,
} from '@/lib/calorieSource';

describe('calorie source labels', () => {
  it('uses the USDA full label for estimated calories', () => {
    expect(calorieSourceFromLookup({ estimated: true }, false)).toBe('estimated');
    expect(calorieSourceLabel('estimated').full).toBe(USDA_ESTIMATE_FULL);
    expect(calorieSourceLabel('estimated').short).toBe('Estimated from USDA');
  });

  it('marks catalog matches and manual entry distinctly', () => {
    expect(calorieSourceFromLookup({ estimated: false }, false)).toBe('matched');
    expect(calorieSourceFromLookup(null, true)).toBe('manual');
    expect(calorieSourceLabel('matched').short).toBe('Matched');
    expect(calorieSourceLabel('manual').short).toBe('Manual');
  });
});
