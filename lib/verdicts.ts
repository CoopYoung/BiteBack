export const VERDICT_NOTE_MAX = 280;
export const VERDICT_RATE_LIMIT = 20;
export const FRIENDS_PICKS_DAYS = 30;
/** Same-city followers notified for one Go verdict, newest follows first. */
export const GO_VERDICT_NOTIFY_FANOUT = 500;

export const VERDICTS = ['go', 'avoid'] as const;
export type VerdictKind = (typeof VERDICTS)[number];

export interface VerdictTally {
  goCount: number;
  avoidCount: number;
  totalCount: number;
  goPct: number | null;
}

export interface RestaurantVerdict {
  id: string;
  user_id: string;
  receipt_id?: string | null;
  verdict: VerdictKind;
  caption?: string | null;
  restaurant_key: string;
  city_key: string;
  restaurant_name: string;
  city: string;
  hidden_at?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface FriendsGoPick {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  goCount: number;
  latestAt: string;
}

export function isVerdictKind(value: unknown): value is VerdictKind {
  return value === 'go' || value === 'avoid';
}

export function verdictNote(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  if (!text) return null;
  return text.slice(0, VERDICT_NOTE_MAX);
}

export function emptyVerdictTally(): VerdictTally {
  return { goCount: 0, avoidCount: 0, totalCount: 0, goPct: null };
}

/** Go share of visible verdicts. Hidden and blocked authors are already removed. */
export function tallyVerdicts(rows: Array<{ verdict: VerdictKind }>): VerdictTally {
  let goCount = 0;
  let avoidCount = 0;
  for (const row of rows) {
    if (row.verdict === 'go') goCount += 1;
    else if (row.verdict === 'avoid') avoidCount += 1;
  }
  const totalCount = goCount + avoidCount;
  return {
    goCount,
    avoidCount,
    totalCount,
    goPct: totalCount === 0 ? null : Math.round((100 * goCount) / totalCount),
  };
}

export function verdictTallyFromRow(row: {
  go_count?: unknown;
  avoid_count?: unknown;
  total_count?: unknown;
  go_pct?: unknown;
}): VerdictTally {
  const goCount = Math.max(0, Math.floor(Number(row.go_count) || 0));
  const avoidCount = Math.max(0, Math.floor(Number(row.avoid_count) || 0));
  const totalCount = Math.max(0, Math.floor(Number(row.total_count) || goCount + avoidCount));
  const parsedPct = row.go_pct == null || row.go_pct === '' ? null : Number(row.go_pct);
  return {
    goCount,
    avoidCount,
    totalCount,
    goPct: totalCount === 0 || parsedPct == null || !Number.isFinite(parsedPct) ? null : parsedPct,
  };
}

export function verdictLabel(kind: VerdictKind): string {
  return kind === 'go' ? 'Go' : 'Avoid';
}
