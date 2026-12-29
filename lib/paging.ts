import type { HistorySort } from '@/lib/historySort';

export interface TimeIdCursor {
  createdAt: string;
  id: string;
}

export interface HistoryCursor extends TimeIdCursor {
  sortValue: number | null;
}

export interface TimeIdRow {
  id: string;
  created_at: string;
}

export interface HistoryPageRow extends TimeIdRow {
  total: number | string | null;
  calories_per_dollar?: number | string | null;
}

/** Clamp a page size to 1..max. Unknown values use the fallback. */
export function pageLimit(limit: number | undefined, fallback: number, max: number): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : fallback;
  return Math.min(max, Math.max(1, raw));
}

function quoteFilterValue(value: string): string {
  if (/^[A-Za-z0-9._+-]+$/.test(value)) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * PostgREST filter for the next page when rows are ordered by
 * created_at DESC, id DESC.
 */
export function timeIdAfterFilter(cursor: TimeIdCursor): string {
  const created = quoteFilterValue(cursor.createdAt);
  const id = quoteFilterValue(cursor.id);
  return `created_at.lt.${created},and(created_at.eq.${created},id.lt.${id})`;
}

/**
 * Next-page filter for history sorts. Best deal and highest spend keep
 * the newer scan, then the smaller id, when the sort value ties.
 */
function historySortValue(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function historyAfterFilter(sort: HistorySort, cursor: HistoryCursor): string {
  if (sort === 'newest') return timeIdAfterFilter(cursor);
  const column = sort === 'score' ? 'calories_per_dollar' : 'total';
  const created = quoteFilterValue(cursor.createdAt);
  const id = quoteFilterValue(cursor.id);
  if (cursor.sortValue == null) {
    return [
      `and(${column}.is.null,created_at.lt.${created})`,
      `and(${column}.is.null,created_at.eq.${created},id.lt.${id})`,
    ].join(',');
  }
  const value = String(cursor.sortValue);
  return [
    `${column}.lt.${value}`,
    `and(${column}.eq.${value},created_at.lt.${created})`,
    `and(${column}.eq.${value},created_at.eq.${created},id.lt.${id})`,
    `${column}.is.null`,
  ].join(',');
}

export function historyCursorFrom(row: HistoryPageRow, sort: HistorySort): HistoryCursor {
  const sortValue =
    sort === 'score'
      ? historySortValue(row.calories_per_dollar)
      : sort === 'spend'
        ? historySortValue(row.total)
        : 0;
  return { id: row.id, createdAt: row.created_at, sortValue };
}

export function timeIdCursorFrom(row: TimeIdRow): TimeIdCursor {
  return { id: row.id, createdAt: row.created_at };
}

/** True when `row` belongs on a later newest-first page than `cursor`. */
export function isAfterTimeId(row: TimeIdRow, cursor: TimeIdCursor): boolean {
  if (row.created_at < cursor.createdAt) return true;
  if (row.created_at > cursor.createdAt) return false;
  return row.id < cursor.id;
}

export function isAfterHistory(row: HistoryPageRow, sort: HistorySort, cursor: HistoryCursor): boolean {
  if (sort === 'score' || sort === 'spend') {
    const value = historySortValue(sort === 'score' ? row.calories_per_dollar : row.total);
    if (cursor.sortValue == null) {
      if (value != null) return false;
      return isAfterTimeId(row, cursor);
    }
    if (value == null) return true;
    if (value < cursor.sortValue) return true;
    if (value > cursor.sortValue) return false;
  }
  return isAfterTimeId(row, cursor);
}

export function pageAfterCursor<T>(rows: T[], limit: number, keep: (row: T) => boolean): T[] {
  return rows.filter(keep).slice(0, limit);
}

interface NewestQuery<T> {
  order: (column: string, options: { ascending: boolean }) => T;
  or: (filters: string) => T;
  limit: (count: number) => T;
}

/** Apply newest-first order, an optional keyset cursor, and the page size. */
export function applyNewestPage<T extends NewestQuery<T>>(
  query: T,
  limit: number,
  cursor?: TimeIdCursor | null,
): T {
  let next = query.order('created_at', { ascending: false }).order('id', { ascending: false });
  if (cursor?.id && cursor.createdAt) {
    next = next.or(timeIdAfterFilter(cursor));
  }
  return next.limit(limit);
}
