import {
  deviceTimeZone,
  localDay,
  localDayStart,
  previousLocalDay,
} from '@/lib/localDay';

describe('localDay', () => {
  it('uses the UTC calendar day when the zone is UTC', () => {
    expect(localDay('2026-12-29T23:30:00.000Z', 'UTC')).toBe('2026-12-29');
    expect(localDay('2026-12-30T00:30:00.000Z', 'UTC')).toBe('2026-12-30');
  });

  it('keeps 5:30 PM and 6:30 PM Chicago on the same local day', () => {
    // CST is UTC-6 in December.
    expect(localDay('2026-12-29T23:30:00.000Z', 'America/Chicago')).toBe('2026-12-29');
    expect(localDay('2026-12-30T00:30:00.000Z', 'America/Chicago')).toBe('2026-12-29');
  });

  it('rolls to the previous local day just before Chicago midnight', () => {
    expect(localDay('2026-12-30T05:59:00.000Z', 'America/Chicago')).toBe('2026-12-29');
    expect(localDay('2026-12-30T06:00:00.000Z', 'America/Chicago')).toBe('2026-12-30');
  });

  it('keeps the spring-forward morning on the same Chicago day', () => {
    // 2026-03-08 02:00 CST jumps to 03:00 CDT.
    expect(localDay('2026-03-08T07:30:00.000Z', 'America/Chicago')).toBe('2026-03-08');
    expect(localDay('2026-03-08T08:30:00.000Z', 'America/Chicago')).toBe('2026-03-08');
    expect(localDay('2026-03-08T05:59:00.000Z', 'America/Chicago')).toBe('2026-03-07');
    expect(localDay('2026-03-08T06:00:00.000Z', 'America/Chicago')).toBe('2026-03-08');
  });

  it('keeps the fall-back morning on the same Chicago day', () => {
    // 2026-11-01 02:00 CDT falls back to 01:00 CST.
    expect(localDay('2026-11-01T05:30:00.000Z', 'America/Chicago')).toBe('2026-11-01');
    expect(localDay('2026-11-01T06:30:00.000Z', 'America/Chicago')).toBe('2026-11-01');
    expect(localDay('2026-11-01T04:59:00.000Z', 'America/Chicago')).toBe('2026-10-31');
    expect(localDay('2026-11-01T05:00:00.000Z', 'America/Chicago')).toBe('2026-11-01');
  });

  it('returns null for an invalid timestamp', () => {
    expect(localDay('not-a-date')).toBeNull();
  });
});

describe('previousLocalDay', () => {
  it('steps back across a month boundary', () => {
    expect(previousLocalDay('2026-03-01')).toBe('2026-02-28');
  });

  it('returns null for an impossible day', () => {
    expect(previousLocalDay('2026-02-31')).toBeNull();
  });
});

describe('localDayStart', () => {
  it('is Chicago midnight six days earlier', () => {
    const now = new Date('2026-12-29T18:00:00.000Z');
    const start = localDayStart(now, 6, 'America/Chicago');
    expect(localDay(start, 'America/Chicago')).toBe('2026-12-23');
    expect(localDay(new Date(start.getTime() - 1000), 'America/Chicago')).toBe('2026-12-22');
  });
});

describe('deviceTimeZone', () => {
  it('returns an IANA zone', () => {
    expect(deviceTimeZone()).toMatch(/^[A-Za-z0-9_+\-/]+$/);
  });
});
