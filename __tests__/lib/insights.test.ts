import {
  budgetProgress,
  clampMedianSavings,
  currentLocalMonth,
  daysElapsedInMonth,
  daysInMonth,
  isValidMonthlyBudget,
  parseMonthlyBudget,
  projectMonthEndSpend,
  receiptInMonth,
  shouldShowBudgetNudge,
  summarizeMonthlyInsights,
  type MonthlyInsights,
} from '@/lib/insights';

describe('projectMonthEndSpend', () => {
  it('scales spend by days elapsed over days in the month', () => {
    expect(projectMonthEndSpend(100, 10, 31)).toBeCloseTo(310);
  });

  it('returns the actual spend once the month is complete', () => {
    expect(projectMonthEndSpend(80, 31, 31)).toBe(80);
  });

  it('returns 0 when nothing has been spent', () => {
    expect(projectMonthEndSpend(0, 10, 31)).toBe(0);
  });
});

describe('clampMedianSavings', () => {
  it('saves the gap when the diner paid under the median', () => {
    expect(clampMedianSavings(10, 7)).toBe(3);
  });

  it('reports overspend when the diner paid over the median', () => {
    expect(clampMedianSavings(10, 12)).toBe(-2);
  });

  it('clamps a huge save or overspend to the median', () => {
    expect(clampMedianSavings(10, 0)).toBe(10);
    expect(clampMedianSavings(10, 100)).toBe(-10);
  });
});

describe('local month boundaries', () => {
  it('keeps a Chicago receipt just before local midnight in November', () => {
    // 2026-12-01 05:30 UTC is 2026-11-30 23:30 in Chicago.
    expect(
      receiptInMonth(
        { createdAt: '2026-12-01T05:30:00.000Z' },
        '2026-11-01',
        'America/Chicago',
      ),
    ).toBe(true);
    expect(
      receiptInMonth(
        { createdAt: '2026-12-01T05:30:00.000Z' },
        '2026-12-01',
        'America/Chicago',
      ),
    ).toBe(false);
  });

  it('puts a Chicago receipt just after local midnight in December', () => {
    expect(
      receiptInMonth(
        { createdAt: '2026-12-01T06:30:00.000Z' },
        '2026-12-01',
        'America/Chicago',
      ),
    ).toBe(true);
  });

  it('lets a reviewed receipt_date win over created_at', () => {
    expect(
      receiptInMonth(
        { createdAt: '2026-12-01T06:30:00.000Z', receiptDate: '2026-11-15' },
        '2026-11-01',
        'America/Chicago',
      ),
    ).toBe(true);
  });

  it('uses today as days elapsed in the current local month', () => {
    const now = new Date('2026-12-29T18:00:00.000Z');
    expect(currentLocalMonth(now, 'UTC')).toBe('2026-12-01');
    expect(daysElapsedInMonth('2026-12-01', now, 'UTC')).toBe(29);
    expect(daysInMonth('2026-12-01')).toBe(31);
    expect(daysElapsedInMonth('2026-11-01', now, 'UTC')).toBe(30);
  });
});

describe('summarizeMonthlyInsights', () => {
  const now = new Date('2026-12-10T18:00:00.000Z');

  it('skips drafts, averages unique places, and ranks the top meals', () => {
    const insights = summarizeMonthlyInsights({
      month: '2026-12-01',
      timeZone: 'UTC',
      budget: 200,
      now,
      receipts: [
        {
          id: 'draft',
          restaurantName: 'Draft Cafe',
          city: 'Austin',
          total: 0,
          totalCalories: 0,
          caloriesPerDollar: 0,
          createdAt: '2026-12-09T12:00:00.000Z',
        },
        {
          id: 'burger',
          restaurantName: 'Burger',
          city: 'Austin',
          total: 10,
          totalCalories: 1800,
          caloriesPerDollar: 180,
          createdAt: '2026-12-08T12:00:00.000Z',
        },
        {
          id: 'salad',
          restaurantName: 'Salad',
          city: 'Austin',
          total: 20,
          totalCalories: 600,
          caloriesPerDollar: 30,
          createdAt: '2026-12-07T12:00:00.000Z',
        },
        {
          id: 'old',
          restaurantName: 'Old',
          city: 'Austin',
          total: 9,
          totalCalories: 900,
          caloriesPerDollar: 100,
          createdAt: '2026-11-07T12:00:00.000Z',
        },
      ],
      lineItems: [
        { receiptId: 'burger', itemName: 'Combo', price: 8 },
        { receiptId: 'salad', itemName: 'Bowl', price: 14 },
        { receiptId: 'draft', itemName: 'Nope', price: 4 },
      ],
      medians: [
        { itemName: 'combo', restaurantName: 'Burger', city: 'Austin', medianPrice: 10 },
        { itemName: 'bowl', restaurantName: 'Salad', city: 'Austin', medianPrice: 12 },
      ],
      bitterScores: [
        { restaurantKey: 'burger', cityKey: 'austin', score: 80 },
        { restaurantKey: 'salad', cityKey: 'austin', score: 40 },
      ],
    });

    expect(insights.receiptCount).toBe(2);
    expect(insights.spent).toBe(30);
    expect(insights.avgCaloriesPerDollar).toBe(80);
    expect(insights.avgBitterScale).toBe(60);
    expect(insights.savedVsMedian).toBe(0);
    expect(insights.projectedSpend).toBeCloseTo(93);
    expect(insights.topMeals.map((meal) => meal.id)).toEqual(['burger', 'salad']);
  });
});

describe('budget helpers', () => {
  it('parses a dollar amount and rejects a non-positive budget', () => {
    expect(parseMonthlyBudget(' 12.345 ')).toBe(12.35);
    expect(parseMonthlyBudget('')).toBeNull();
    expect(isValidMonthlyBudget(12.35)).toBe(true);
    expect(isValidMonthlyBudget(0)).toBe(false);
    expect(isValidMonthlyBudget(100000.01)).toBe(false);
  });

  it('shows a nudge only when projected spend exceeds the budget', () => {
    const base: MonthlyInsights = {
      month: '2026-12-01',
      timeZone: 'UTC',
      budget: 100,
      spent: 40,
      projectedSpend: 120,
      daysElapsed: 10,
      daysInMonth: 31,
      receiptCount: 2,
      avgCaloriesPerDollar: 80,
      avgBitterScale: 50,
      savedVsMedian: 1,
      topMeals: [],
    };
    expect(shouldShowBudgetNudge(base)).toBe(true);
    expect(shouldShowBudgetNudge({ ...base, projectedSpend: 90 })).toBe(false);
    expect(shouldShowBudgetNudge({ ...base, budget: null })).toBe(false);
    expect(budgetProgress(50, 100)).toBe(0.5);
  });
});

describe('savings and quantity', () => {
  it('multiplies the clamped per-unit median gap by the line quantity', () => {
    const insights = summarizeMonthlyInsights({
      month: '2026-12-01',
      timeZone: 'UTC',
      budget: null,
      now: new Date('2026-12-10T18:00:00.000Z'),
      receipts: [
        {
          id: 'qty',
          restaurantName: 'Burger',
          city: 'Austin',
          total: 30,
          totalCalories: 900,
          caloriesPerDollar: 30,
          createdAt: '2026-12-08T12:00:00.000Z',
        },
      ],
      lineItems: [
        { receiptId: 'qty', itemName: 'Combo', price: 8, quantity: 3 },
        { receiptId: 'qty', itemName: 'Combo', price: 8 },
        { receiptId: 'qty', itemName: 'Combo', price: 12, quantity: 2 },
        { receiptId: 'qty', itemName: 'Combo', price: 8, quantity: -4 },
      ],
      medians: [{ itemName: 'combo', restaurantName: 'Burger', city: 'Austin', medianPrice: 10 }],
      bitterScores: [],
    });
    // 3 * (10 - 8) + 1 * (10 - 8) + 2 * (10 - 12) + 0 = 4
    expect(insights.savedVsMedian).toBe(4);
  });
});
