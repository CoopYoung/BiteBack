import { COLORS } from '@/constants/colors';

/** Score thresholds — must match constants/colors.ts heat map */
export const SCORE_EXCELLENT = 150;
export const SCORE_FAIR_MIN = 50;

export function calculateValueScore(calories: number, totalSpent: number): number {
  if (totalSpent <= 0) return 0;
  return calories / totalSpent;
}

/**
 * Return the theme color for a cal/$ score.
 * Uses heat map thresholds: green ≥150, amber 50–149, red <50.
 */
export function getScoreColor(score: number): string {
  if (score >= SCORE_EXCELLENT) return COLORS.excellent;
  if (score >= SCORE_FAIR_MIN) return COLORS.good;
  return COLORS.poor;
}

/**
 * Return a human-readable label for a score value.
 */
export function getScoreLabel(score: number): string {
  if (score >= SCORE_EXCELLENT) return 'Excellent Deal';
  if (score >= SCORE_FAIR_MIN) return 'Fair Value';
  return 'Poor Value';
}

export function getValueCategory(caloriesPerDollar: number): 'excellent' | 'good' | 'poor' {
  if (caloriesPerDollar >= 150) return 'excellent';
  if (caloriesPerDollar >= 50) return 'good';
  return 'poor';
}

export function sumKnownCalories(
  items: Array<{ calories?: number | null }>
): number {
  return items.reduce((total, item) => total + (item.calories ?? 0), 0);
}

export function hasUnknownCalories(
  items: Array<{ calories?: number | null }>
): boolean {
  return items.some((item) => item.calories == null);
}

/**
 * Coerce values that PostgREST returns as strings for Postgres numeric columns.
 */
export function asNumber(value: number | string | null | undefined): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function formatCurrency(amount: number | string | null | undefined): string {
  return `$${asNumber(amount).toFixed(2)}`;
}

export function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** Compact calories-per-dollar figure used after the metric is named once. */
export function formatCaloriesPerDollar(score: number | string | null | undefined): string {
  return `${asNumber(score).toFixed(0)} cal/$`;
}

export function formatMealStats(
  calories: number | string | null | undefined,
  total: number | string | null | undefined,
): string {
  return `${asNumber(calories)} cal, ${formatCurrency(total)}`;
}

export function calculateMacroPercentages(
  protein: number,
  carbs: number,
  fat: number
): { protein: number; carbs: number; fat: number } {
  const proteinCals = protein * 4;
  const carbsCals = carbs * 4;
  const fatCals = fat * 9;
  const total = proteinCals + carbsCals + fatCals;

  if (total === 0) {
    return { protein: 0, carbs: 0, fat: 0 };
  }

  return {
    protein: Math.round((proteinCals / total) * 100),
    carbs: Math.round((carbsCals / total) * 100),
    fat: Math.round((fatCals / total) * 100),
  };
}

export function fuzzyMatch(input: string, target: string): number {
  const inputLower = input.toLowerCase();
  const targetLower = target.toLowerCase();

  if (inputLower === targetLower) return 1;
  if (targetLower.includes(inputLower)) return 0.8;
  if (inputLower.includes(targetLower)) return 0.6;

  let matches = 0;
  for (const char of inputLower) {
    if (targetLower.includes(char)) matches++;
  }

  return matches / Math.max(inputLower.length, targetLower.length);
}
