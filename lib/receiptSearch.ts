const SEARCH_MAX = 80;

/** Literal restaurant text for history search. Wildcards are removed. */
export function normalizeReceiptSearch(query: string | undefined): string {
  return (query ?? '').trim().replace(/[%_\\]/g, '').slice(0, SEARCH_MAX);
}
