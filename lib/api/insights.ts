import { supabase } from '@/lib/supabase';
import { withOfflineCache } from '@/lib/api/cache';
import { runRead } from '@/lib/api/read';
import {
  demoMonthlyInsights,
  demoSetMonthlyBudget,
  isDemoMode,
} from '@/lib/demo';
import {
  BEST_VALUE_MEAL_MIN,
  currentLocalMonth,
  isValidMonthlyBudget,
  monthStart,
  type MonthlyInsights,
  type MonthlyInsightsMeal,
} from '@/lib/insights';
import { asNumber } from '@/lib/utils';

function asMeal(value: unknown): MonthlyInsightsMeal | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.restaurant_name !== 'string') return null;
  return {
    id: row.id,
    restaurantName: row.restaurant_name,
    caloriesPerDollar: asNumber(row.calories_per_dollar as number | string | null),
    total: asNumber(row.total as number | string | null),
  };
}

function asInsights(value: unknown, fallbackMonth: string): MonthlyInsights {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const meals = Array.isArray(row.top_meals)
    ? row.top_meals
        .map(asMeal)
        .filter((meal): meal is MonthlyInsightsMeal => meal != null && meal.caloriesPerDollar >= BEST_VALUE_MEAL_MIN)
    : [];
  const budgetRaw = row.budget;
  const bitterRaw = row.avg_bitter_scale;
  return {
    month: typeof row.month === 'string' ? monthStart(row.month) ?? fallbackMonth : fallbackMonth,
    timeZone: typeof row.time_zone === 'string' && row.time_zone ? row.time_zone : 'UTC',
    budget: budgetRaw == null ? null : asNumber(budgetRaw as number | string),
    spent: asNumber(row.spent as number | string | null),
    projectedSpend: asNumber(row.projected_spend as number | string | null),
    daysElapsed: asNumber(row.days_elapsed as number | string | null),
    daysInMonth: asNumber(row.days_in_month as number | string | null),
    receiptCount: asNumber(row.receipt_count as number | string | null),
    avgCaloriesPerDollar: asNumber(row.avg_calories_per_dollar as number | string | null),
    avgBitterScale: bitterRaw == null ? null : asNumber(bitterRaw as number | string),
    savedVsMedian: asNumber(row.saved_vs_median as number | string | null),
    topMeals: meals,
  };
}

/** Owner-only monthly spend, budget pace, and value insights. */
export async function fetchMyMonthlyInsights(
  userId: string,
  month?: string | null,
): Promise<MonthlyInsights> {
  const resolved = monthStart(month) ?? currentLocalMonth();
  if (isDemoMode()) return demoMonthlyInsights(userId, resolved);
  const cacheKey = `cache:monthly-insights:${userId}:${resolved}`;
  return withOfflineCache(
    cacheKey,
    async () => {
      const { data, error } = await runRead(async () => {
        const result = await supabase.rpc('get_my_monthly_insights', { p_month: resolved });
        if (result.error) throw result.error;
        return result;
      });
      if (error) throw error;
      return asInsights(data, resolved);
    },
    'Failed to fetch monthly insights',
  );
}

/**
 * Store or clear the signed-in diner's monthly food budget.
 * Pass null to clear. The server rejects a non-positive or oversized amount.
 */
export async function setMyMonthlyBudget(
  userId: string,
  amount: number | null,
): Promise<number | null> {
  if (!isValidMonthlyBudget(amount)) {
    throw new Error('Failed to save monthly budget: enter an amount greater than 0');
  }
  if (isDemoMode()) return demoSetMonthlyBudget(userId, amount);
  try {
    const { data, error } = await supabase.rpc('set_my_monthly_budget', { p_amount: amount });
    if (error) throw error;
    if (data == null) return null;
    return asNumber(data as number | string);
  } catch (error) {
    throw new Error(
      `Failed to save monthly budget: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
