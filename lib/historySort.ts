import { asNumber } from '@/lib/utils';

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

/**
 * Best deal is higher calories per dollar. Highest spend is the larger total.
 * A tie keeps the newer scan. Drafts with a zero score or total fall to the end.
 */
export function compareHistory(sort: HistorySort, left: HistorySortable, right: HistorySortable): number {
  if (sort === 'score') {
    const gap = asNumber(right.calories_per_dollar) - asNumber(left.calories_per_dollar);
    if (gap !== 0) return gap;
  } else if (sort === 'spend') {
    const gap = asNumber(right.total) - asNumber(left.total);
    if (gap !== 0) return gap;
  }
  return byNewest(left, right);
}

export function sortHistoryReceipts<T extends HistorySortable>(receipts: T[], sort: HistorySort): T[] {
  return [...receipts].sort((left, right) => compareHistory(sort, left, right));
}
