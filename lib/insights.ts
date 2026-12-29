import { localDay } from '@/lib/localDay';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { SCORE_FAIR_MIN, asNumber } from '@/lib/utils';

/** Best-value meals must clear the fair calories-per-dollar band. */
export const BEST_VALUE_MEAL_MIN = SCORE_FAIR_MIN;

/** Highest monthly food budget a diner can store. */
export const MONTHLY_BUDGET_MAX = 100000;

/** How many past months the insights picker can open. */
export const INSIGHTS_MONTH_LOOKBACK = 12;

const MONTH_PATTERN = /^\d{4}-\d{2}-01$/;

export interface MonthlyInsightsMeal {
  id: string;
  restaurantName: string;
  caloriesPerDollar: number;
  total: number;
}

export interface MonthlyInsights {
  month: string;
  timeZone: string;
  budget: number | null;
  spent: number;
  projectedSpend: number;
  daysElapsed: number;
  daysInMonth: number;
  receiptCount: number;
  avgCaloriesPerDollar: number;
  avgBitterScale: number | null;
  savedVsMedian: number;
  topMeals: MonthlyInsightsMeal[];
}

export interface InsightsReceiptInput {
  id: string;
  restaurantName: string;
  city?: string | null;
  total: number | string | null;
  totalCalories: number | string | null;
  caloriesPerDollar: number | string | null;
  createdAt: string;
  receiptDate?: string | null;
}

export interface InsightsLineItemInput {
  receiptId: string;
  itemName: string;
  price: number | string | null;
  /** Units on the line. `price` is the unit price. Missing counts as 1; negative counts as 0. */
  quantity?: number | string | null;
}

export interface InsightsMedianInput {
  itemName: string;
  restaurantName?: string | null;
  city?: string | null;
  medianPrice: number | string | null;
}

export interface InsightsBitterInput {
  restaurantKey: string;
  cityKey: string;
  score: number | string | null;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** First calendar day of a YYYY-MM or YYYY-MM-DD month, or null. */
export function monthStart(value: string | null | undefined): string | null {
  const raw = (value ?? '').trim();
  if (/^\d{4}-\d{2}$/.test(raw)) return `${raw}-01`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw.slice(0, 7)}-01`;
  return null;
}

/** Current local month as YYYY-MM-01. */
export function currentLocalMonth(now: Date = new Date(), timeZone?: string): string {
  const day = localDay(now, timeZone) ?? localDay(now) ?? '1970-01-01';
  return `${day.slice(0, 7)}-01`;
}

/** Shift a month start by `delta` calendar months. */
export function shiftMonth(month: string, delta: number): string | null {
  const start = monthStart(month);
  if (!start) return null;
  const year = Number(start.slice(0, 4));
  const monthIndex = Number(start.slice(5, 7)) - 1 + delta;
  const shifted = new Date(Date.UTC(year, monthIndex, 1));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-01`;
}

export function daysInMonth(month: string): number {
  const start = monthStart(month);
  if (!start) return 0;
  const year = Number(start.slice(0, 4));
  const monthIndex = Number(start.slice(5, 7));
  return new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
}

/**
 * Local calendar day for a receipt. A reviewed receipt_date wins.
 * Otherwise the instant is bucketed in the diner's zone.
 */
export function receiptLocalDay(
  receipt: Pick<InsightsReceiptInput, 'createdAt' | 'receiptDate'>,
  timeZone?: string,
): string | null {
  const reviewed = receipt.receiptDate?.trim() ?? '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(reviewed)) return reviewed;
  return localDay(receipt.createdAt, timeZone);
}

export function receiptInMonth(
  receipt: Pick<InsightsReceiptInput, 'createdAt' | 'receiptDate'>,
  month: string,
  timeZone?: string,
): boolean {
  const start = monthStart(month);
  const next = start ? shiftMonth(start, 1) : null;
  const day = receiptLocalDay(receipt, timeZone);
  if (!start || !next || !day) return false;
  return day >= start && day < next;
}

/**
 * Days used for the pace projection. A past month is complete. The
 * current month uses today's local day-of-month. A future month is 0.
 */
export function daysElapsedInMonth(
  month: string,
  now: Date = new Date(),
  timeZone?: string,
): number {
  const start = monthStart(month);
  const current = currentLocalMonth(now, timeZone);
  const length = daysInMonth(start ?? '');
  if (!start || length <= 0) return 0;
  if (start < current) return length;
  if (start > current) return 0;
  const today = localDay(now, timeZone);
  const day = today ? Number(today.slice(8, 10)) : 0;
  if (!Number.isFinite(day) || day <= 0) return 0;
  return Math.min(day, length);
}

/** Straight-line month-end spend from the pace so far. */
export function projectMonthEndSpend(
  spent: number,
  daysElapsed: number,
  monthLength: number,
): number {
  if (!(spent > 0) || !(daysElapsed > 0) || !(monthLength > 0)) return 0;
  if (daysElapsed >= monthLength) return spent;
  return (spent / daysElapsed) * monthLength;
}

/**
 * Savings versus the crowd median, clamped to ± the median so a tiny
 * or huge outlier cannot dominate the month.
 */
export function clampMedianSavings(medianPrice: number, paidPrice: number): number {
  if (!(medianPrice > 0) || !Number.isFinite(paidPrice)) return 0;
  const delta = medianPrice - paidPrice;
  return Math.max(-medianPrice, Math.min(medianPrice, delta));
}

export function parseMonthlyBudget(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100) / 100;
}

export function isValidMonthlyBudget(amount: number | null): boolean {
  if (amount == null) return true;
  return amount > 0 && amount <= MONTHLY_BUDGET_MAX;
}

export function shouldShowBudgetNudge(insights: MonthlyInsights | null): boolean {
  if (!insights || insights.budget == null || !(insights.budget > 0)) return false;
  return insights.projectedSpend > insights.budget;
}

export function budgetProgress(spent: number, budget: number | null): number {
  if (budget == null || !(budget > 0)) return 0;
  return Math.max(0, spent / budget);
}

/**
 * Units on a line. A missing or non-finite quantity counts as 1, matching
 * COALESCE(quantity, 1) in get_my_monthly_insights. A negative quantity
 * counts as 0 so it cannot flip a saving into an overspend.
 */
function lineQuantity(quantity: number | string | null | undefined): number {
  if (quantity == null || quantity === '') return 1;
  const value = asNumber(quantity);
  if (!Number.isFinite(value)) return 1;
  return Math.max(value, 0);
}

function itemKey(name: string): string {
  return name.trim().toLowerCase();
}

function findMedian(
  item: InsightsLineItemInput,
  receipt: InsightsReceiptInput,
  medians: InsightsMedianInput[],
): InsightsMedianInput | null {
  const name = itemKey(item.itemName);
  const restaurant = restaurantKey(receipt.restaurantName);
  const city = cityKey(receipt.city);
  return (
    medians.find((median) => {
      if (itemKey(median.itemName) !== name) return false;
      if (restaurantKey(median.restaurantName ?? '') !== restaurant) return false;
      if (cityKey(median.city) !== city) return false;
      return asNumber(median.medianPrice) > 0;
    }) ?? null
  );
}

export function summarizeMonthlyInsights(input: {
  month: string;
  timeZone: string;
  budget: number | null;
  receipts: InsightsReceiptInput[];
  lineItems: InsightsLineItemInput[];
  medians: InsightsMedianInput[];
  bitterScores: InsightsBitterInput[];
  now?: Date;
}): MonthlyInsights {
  const month = monthStart(input.month) ?? currentLocalMonth(input.now, input.timeZone);
  const now = input.now ?? new Date();
  const scored = input.receipts.filter((receipt) => {
    if (!(asNumber(receipt.total) > 0)) return false;
    return receiptInMonth(receipt, month, input.timeZone);
  });

  let spent = 0;
  let calories = 0;
  const meals: Array<MonthlyInsightsMeal & { createdAt: string }> = [];
  const places = new Map<string, number>();

  for (const receipt of scored) {
    const total = asNumber(receipt.total);
    const score = asNumber(receipt.caloriesPerDollar);
    spent += total;
    calories += asNumber(receipt.totalCalories);
    if (score >= BEST_VALUE_MEAL_MIN) {
      meals.push({
        id: receipt.id,
        restaurantName: receipt.restaurantName,
        caloriesPerDollar: score,
        total,
        createdAt: receipt.createdAt,
      });
    }
    const placeKey = `${restaurantKey(receipt.restaurantName)}|${cityKey(receipt.city)}`;
    if (!places.has(placeKey)) {
      const bitter = input.bitterScores.find(
        (row) =>
          row.restaurantKey === restaurantKey(receipt.restaurantName) &&
          row.cityKey === cityKey(receipt.city),
      );
      if (bitter && Number.isFinite(asNumber(bitter.score))) {
        places.set(placeKey, asNumber(bitter.score));
      }
    }
  }

  const receiptIds = new Set(scored.map((receipt) => receipt.id));
  const receiptById = new Map(scored.map((receipt) => [receipt.id, receipt]));
  let savedVsMedian = 0;
  for (const item of input.lineItems) {
    if (!receiptIds.has(item.receiptId)) continue;
    const receipt = receiptById.get(item.receiptId);
    if (!receipt) continue;
    const median = findMedian(item, receipt, input.medians);
    if (!median) continue;
    savedVsMedian +=
      clampMedianSavings(asNumber(median.medianPrice), asNumber(item.price)) * lineQuantity(item.quantity);
  }

  meals.sort((left, right) => {
    if (right.caloriesPerDollar !== left.caloriesPerDollar) {
      return right.caloriesPerDollar - left.caloriesPerDollar;
    }
    return right.createdAt.localeCompare(left.createdAt);
  });

  const bitterValues = [...places.values()];
  const avgBitterScale =
    bitterValues.length > 0
      ? bitterValues.reduce((sum, score) => sum + score, 0) / bitterValues.length
      : null;

  const elapsed = daysElapsedInMonth(month, now, input.timeZone);
  const length = daysInMonth(month);

  return {
    month,
    timeZone: input.timeZone,
    budget: input.budget,
    spent,
    projectedSpend: projectMonthEndSpend(spent, elapsed, length),
    daysElapsed: elapsed,
    daysInMonth: length,
    receiptCount: scored.length,
    avgCaloriesPerDollar: spent > 0 ? calories / spent : 0,
    avgBitterScale,
    savedVsMedian,
    topMeals: meals.slice(0, 3).map(({ createdAt: _createdAt, ...meal }) => meal),
  };
}

export function isMonthStart(value: string): boolean {
  return MONTH_PATTERN.test(value);
}
