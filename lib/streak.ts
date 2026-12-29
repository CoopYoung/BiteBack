import { localDay, previousLocalDay } from '@/lib/localDay';

/**
 * Consecutive scored days ending today, or yesterday if today has no scan.
 * A gap before that ends the streak. Days are the device's local calendar.
 */
export function currentStreak(
  createdAt: string[],
  now: Date = new Date(),
  timeZone?: string,
): number {
  const days = new Set<string>();
  for (const value of createdAt) {
    const day = localDay(value, timeZone);
    if (day) days.add(day);
  }
  const today = localDay(now, timeZone);
  if (!today) return 0;
  const yesterday = previousLocalDay(today);
  let cursor: string | null =
    days.has(today) ? today : yesterday && days.has(yesterday) ? yesterday : null;
  let count = 0;
  while (cursor && days.has(cursor)) {
    count += 1;
    cursor = previousLocalDay(cursor);
  }
  return count;
}
