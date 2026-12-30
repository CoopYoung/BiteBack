export type CalorieSource = 'estimated' | 'matched' | 'manual';

export const USDA_ESTIMATE_SHORT = 'Estimated from USDA';
export const USDA_ESTIMATE_FULL = 'Estimated from USDA FoodData Central';
export const CALORIE_ESTIMATE_NOTICE =
  'Calorie counts and calories-per-dollar scores are estimates from receipt items, USDA lookups, or values you enter. They are not medical or dietary advice.';

export function calorieSourceLabel(source: CalorieSource): { short: string; full: string } {
  if (source === 'estimated') {
    return { short: USDA_ESTIMATE_SHORT, full: USDA_ESTIMATE_FULL };
  }
  if (source === 'matched') {
    return { short: 'Matched', full: 'Matched from the food catalog' };
  }
  return { short: 'Manual', full: 'Calories entered by hand' };
}

export function calorieSourceFromLookup(
  nutrition: { estimated?: boolean } | null,
  typed: boolean,
): CalorieSource | null {
  if (typed) return 'manual';
  if (!nutrition) return null;
  return nutrition.estimated ? 'estimated' : 'matched';
}
