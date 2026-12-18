const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC calendar day, matching the badge streak's scan_day. */
export function utcDay(value: string): string | null {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString().slice(0, 10);
}

function previousDay(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

/**
 * Consecutive scored days ending today, or yesterday if today has no scan.
 * A gap before that ends the streak. Days are UTC.
 */
export function currentStreak(createdAt: string[], now: Date = new Date()): number {
  const days = new Set<string>();
  for (const value of createdAt) {
    const day = utcDay(value);
    if (day) days.add(day);
  }
  const today = now.toISOString().slice(0, 10);
  const yesterday = previousDay(today);
  let cursor: string | null = days.has(today) ? today : days.has(yesterday) ? yesterday : null;
  let count = 0;
  while (cursor && days.has(cursor)) {
    count += 1;
    cursor = previousDay(cursor);
  }
  return count;
}
