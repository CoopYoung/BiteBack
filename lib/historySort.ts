export const HISTORY_SORTS = ['newest', 'score', 'spend'] as const;
export type HistorySort = (typeof HISTORY_SORTS)[number];

export interface HistorySortable {
  id?: string;
  total: number | string | null;
  calories_per_dollar?: number | string | null;
  created_at: string;
}

/** Unknown values stay on newest, which is the history default. */
export function historySort(value: string | undefined): HistorySort {
  if (value === 'score' || value === 'spend') return value;
  return 'newest';
}

function byNewest(left: HistorySortable, right: HistorySortable): number {
  if (left.created_at !== right.created_at) {
    return left.created_at < right.created_at ? 1 : -1;
  }
  const leftId = left.id ?? '';
  const rightId = right.id ?? '';
  if (leftId === rightId) return 0;
  return leftId < rightId ? 1 : -1;
}

function sortNumber(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Best deal is higher calories per dollar. Highest spend is the larger total.
 * A tie keeps the newer scan. Null scores and totals sort last, matching
 * DESC NULLS LAST.
 */
export function compareHistory(sort: HistorySort, left: HistorySortable, right: HistorySortable): number {
  if (sort === 'score' || sort === 'spend') {
    const leftValue = sortNumber(sort === 'score' ? left.calories_per_dollar : left.total);
    const rightValue = sortNumber(sort === 'score' ? right.calories_per_dollar : right.total);
    if (leftValue == null && rightValue == null) return byNewest(left, right);
    if (leftValue == null) return 1;
    if (rightValue == null) return -1;
    const gap = rightValue - leftValue;
    if (gap !== 0) return gap;
  }
  return byNewest(left, right);
}

export function sortHistoryReceipts<T extends HistorySortable>(receipts: T[], sort: HistorySort): T[] {
  return [...receipts].sort((left, right) => compareHistory(sort, left, right));
}
