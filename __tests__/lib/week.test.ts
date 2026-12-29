import { localDay } from '@/lib/localDay';
import { summarizeWeek, weekStartsAt } from '@/lib/week';

describe('summarizeWeek', () => {
  it('sums spend and keeps the higher score as the best meal', () => {
    const week = summarizeWeek([
      {
        id: 'salad',
        restaurantName: 'Salad Bar',
        total: 13,
        totalCalories: 390,
        caloriesPerDollar: 30,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      {
        id: 'grill',
        restaurantName: 'Gallery Grill',
        total: '8',
        totalCalories: '1600',
        caloriesPerDollar: '200',
        createdAt: '2026-12-17T00:00:00.000Z',
      },
      {
        id: 'draft',
        restaurantName: 'New Receipt',
        total: 0,
        totalCalories: 0,
        caloriesPerDollar: 0,
        createdAt: '2026-12-17T12:00:00.000Z',
      },
    ]);

    expect(week.spent).toBe(21);
    expect(week.caloriesPerDollar).toBeCloseTo(1990 / 21);
    expect(week.receiptCount).toBe(2);
    expect(week.bestMeal).toEqual({
      id: 'grill',
      restaurantName: 'Gallery Grill',
      caloriesPerDollar: 200,
    });
  });

  it('keeps the newer meal when the scores tie', () => {
    const week = summarizeWeek([
      {
        id: 'older',
        restaurantName: 'Older',
        total: 10,
        totalCalories: 500,
        caloriesPerDollar: 50,
        createdAt: '2026-12-10T00:00:00.000Z',
      },
      {
        id: 'newer',
        restaurantName: 'Newer',
        total: 10,
        totalCalories: 500,
        caloriesPerDollar: 50,
        createdAt: '2026-12-11T00:00:00.000Z',
      },
    ]);

    expect(week.bestMeal?.id).toBe('newer');
  });

  it('returns an empty week when nothing is scored', () => {
    expect(summarizeWeek([])).toEqual({
      spent: 0,
      caloriesPerDollar: 0,
      receiptCount: 0,
      bestMeal: null,
    });
  });
});

describe('weekStartsAt', () => {
  it('is local midnight six days before the given instant', () => {
    const now = new Date('2026-12-17T20:00:00.000Z');
    expect(weekStartsAt(now, 'UTC')).toBe('2026-12-11T00:00:00.000Z');
  });

  it('uses the Chicago local calendar, including a late evening that is already tomorrow in UTC', () => {
    // 6:30 PM Chicago on Dec 29 is 00:30 UTC on Dec 30.
    const now = new Date('2026-12-30T00:30:00.000Z');
    const start = new Date(weekStartsAt(now, 'America/Chicago'));
    expect(localDay(now, 'America/Chicago')).toBe('2026-12-29');
    expect(localDay(start, 'America/Chicago')).toBe('2026-12-23');
    expect(localDay(new Date(start.getTime() - 1000), 'America/Chicago')).toBe('2026-12-22');
  });
});
