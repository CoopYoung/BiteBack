import { currentStreak } from '@/lib/streak';

const now = new Date('2026-12-18T15:00:00.000Z');

describe('current streak', () => {
  it('counts today and the days before it', () => {
    expect(
      currentStreak(
        ['2026-12-18T01:00:00.000Z', '2026-12-17T23:00:00.000Z', '2026-12-16T00:00:00.000Z'],
        now,
      ),
    ).toBe(3);
  });

  it('keeps a streak that last scored yesterday', () => {
    expect(currentStreak(['2026-12-17T12:00:00.000Z', '2026-12-16T12:00:00.000Z'], now)).toBe(2);
  });

  it('ends when yesterday was missed', () => {
    expect(currentStreak(['2026-12-15T12:00:00.000Z'], now)).toBe(0);
  });

  it('counts one scan today as one day', () => {
    expect(currentStreak(['2026-12-18T01:00:00.000Z', 'not-a-date'], now)).toBe(1);
  });
});
