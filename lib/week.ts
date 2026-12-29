import { localDayStart } from '@/lib/localDay';
import { asNumber } from '@/lib/utils';

export interface WeekMeal {
  id: string;
  restaurantName: string;
  caloriesPerDollar: number;
}

export interface WeekInReview {
  spent: number;
  caloriesPerDollar: number;
  receiptCount: number;
  bestMeal: WeekMeal | null;
}

export interface WeekReceiptInput {
  id: string;
  restaurantName: string;
  total: number | string | null;
  totalCalories: number | string | null;
  caloriesPerDollar: number | string | null;
  createdAt: string;
}

/**
 * Start of the diner-facing week: local midnight six days ago, so the
 * window is today plus the previous six local calendar days.
 * The weekly leaderboard stays a rolling 7×24h window shared by every diner.
 */
export function weekStartsAt(now: Date = new Date(), timeZone?: string): string {
  return localDayStart(now, 6, timeZone).toISOString();
}

/**
 * Spend is the sum of totals. Calories per dollar is total calories divided
 * by that spend. The best meal is the highest calories-per-dollar receipt,
 * and a tie keeps the newer one. Drafts with no total are skipped.
 */
export function summarizeWeek(receipts: WeekReceiptInput[]): WeekInReview {
  let spent = 0;
  let calories = 0;
  let receiptCount = 0;
  let best: (WeekMeal & { createdAt: string }) | null = null;

  for (const receipt of receipts) {
    const total = asNumber(receipt.total);
    if (!(total > 0)) continue;
    const score = asNumber(receipt.caloriesPerDollar);
    spent += total;
    calories += asNumber(receipt.totalCalories);
    receiptCount += 1;
    if (
      !best ||
      score > best.caloriesPerDollar ||
      (score === best.caloriesPerDollar && receipt.createdAt > best.createdAt)
    ) {
      best = {
        id: receipt.id,
        restaurantName: receipt.restaurantName,
        caloriesPerDollar: score,
        createdAt: receipt.createdAt,
      };
    }
  }

  return {
    spent,
    caloriesPerDollar: spent > 0 ? calories / spent : 0,
    receiptCount,
    bestMeal: best
      ? {
          id: best.id,
          restaurantName: best.restaurantName,
          caloriesPerDollar: best.caloriesPerDollar,
        }
      : null,
  };
}
