import { currentStreak } from '@/lib/streak';

describe('current streak', () => {
  const now = new Date('2026-12-18T15:00:00.000Z');

  it('counts today and the days before it', () => {
    expect(
      currentStreak(
        ['2026-12-18T01:00:00.000Z', '2026-12-17T23:00:00.000Z', '2026-12-16T00:00:00.000Z'],
        now,
        'UTC',
      ),
    ).toBe(3);
  });

  it('keeps a streak that last scored yesterday', () => {
    expect(
      currentStreak(['2026-12-17T12:00:00.000Z', '2026-12-16T12:00:00.000Z'], now, 'UTC'),
    ).toBe(2);
  });

  it('ends when yesterday was missed', () => {
    expect(currentStreak(['2026-12-15T12:00:00.000Z'], now, 'UTC')).toBe(0);
  });

  it('counts one scan today as one day', () => {
    expect(currentStreak(['2026-12-18T01:00:00.000Z', 'not-a-date'], now, 'UTC')).toBe(1);
  });

  it('counts a late Chicago evening scan on the local day, not the UTC day', () => {
    // 6:30 PM Chicago on Dec 17 is already Dec 18 in UTC.
    expect(
      currentStreak(
        ['2026-12-18T00:30:00.000Z', '2026-12-17T18:00:00.000Z'],
        new Date('2026-12-18T15:00:00.000Z'),
        'America/Chicago',
      ),
    ).toBe(1);
  });

  it('keeps a Chicago streak across local midnight rather than UTC midnight', () => {
    expect(
      currentStreak(
        [
          '2026-12-18T23:30:00.000Z', // Dec 18 5:30 PM Chicago
          '2026-12-18T00:30:00.000Z', // Dec 17 6:30 PM Chicago
        ],
        new Date('2026-12-18T23:45:00.000Z'),
        'America/Chicago',
      ),
    ).toBe(2);
  });
});
