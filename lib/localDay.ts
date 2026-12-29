const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatLocalDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseInstant(value: Date | string): Date | null {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  return new Date(time);
}

function partValue(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string {
  return parts.find((part) => part.type === type)?.value ?? '';
}

function formatInZone(date: Date, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = partValue(parts, 'year');
    const month = partValue(parts, 'month');
    const day = partValue(parts, 'day');
    if (!year || !month || !day) return null;
    return `${year}-${month}-${day}`;
  } catch {
    return null;
  }
}

function zoneOffsetMs(date: Date, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(date);
    const year = Number(partValue(parts, 'year'));
    const month = Number(partValue(parts, 'month'));
    const day = Number(partValue(parts, 'day'));
    const hour = Number(partValue(parts, 'hour'));
    const minute = Number(partValue(parts, 'minute'));
    const second = Number(partValue(parts, 'second'));
    if (![year, month, day, hour, minute, second].every((value) => Number.isFinite(value))) {
      return null;
    }
    return Date.UTC(year, month - 1, day, hour, minute, second) - date.getTime();
  } catch {
    return null;
  }
}

function startOfZonedDay(day: string, timeZone: string): Date | null {
  const utcGuess = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(utcGuess)) return null;
  const firstOffset = zoneOffsetMs(new Date(utcGuess), timeZone);
  if (firstOffset == null) return null;
  const first = utcGuess - firstOffset;
  const secondOffset = zoneOffsetMs(new Date(first), timeZone);
  if (secondOffset == null) return null;
  return new Date(utcGuess - secondOffset);
}

function shiftCalendarDay(day: string, days: number): string | null {
  if (!DAY_PATTERN.test(day)) return null;
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const parsed = new Date(Date.UTC(year, month - 1, date + days));
  return `${parsed.getUTCFullYear()}-${pad(parsed.getUTCMonth() + 1)}-${pad(parsed.getUTCDate())}`;
}

/**
 * Calendar day as YYYY-MM-DD.
 * Without a zone, this is the device local day. Tests can inject an IANA zone.
 */
export function localDay(value: Date, timeZone?: string): string;
export function localDay(value: string, timeZone?: string): string | null;
export function localDay(value?: Date | string, timeZone?: string): string | null;
export function localDay(value: Date | string = new Date(), timeZone?: string): string | null {
  const date = parseInstant(value);
  if (!date) return null;
  if (timeZone) return formatInZone(date, timeZone);
  return formatLocalDay(date);
}

/** Previous calendar day for a YYYY-MM-DD value. */
export function previousLocalDay(day: string): string | null {
  if (!DAY_PATTERN.test(day)) return null;
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  const parsed = new Date(year, month - 1, date);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== date
  ) {
    return null;
  }
  parsed.setDate(parsed.getDate() - 1);
  return formatLocalDay(parsed);
}

/** Instant at local midnight, `daysAgo` calendar days before `now`. */
export function localDayStart(
  now: Date = new Date(),
  daysAgo: number = 0,
  timeZone?: string,
): Date {
  if (!timeZone) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 0, 0, 0, 0);
  }
  const today = localDay(now, timeZone);
  const target = today ? shiftCalendarDay(today, -daysAgo) : null;
  const start = target ? startOfZonedDay(target, timeZone) : null;
  return start ?? new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 0, 0, 0, 0);
}

/** IANA time zone reported by the device, or null when Intl cannot resolve one. */
export function deviceTimeZone(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim() ?? '';
    return zone.length > 0 ? zone : null;
  } catch {
    return null;
  }
}
