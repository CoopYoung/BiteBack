import {
  computedReceiptTotal,
  impliedTip,
  localCalendarDay,
  receiptDateInput,
  resolveReviewValues,
  sumLineItems,
  totalsMismatch,
  receiptDateWarning,
  validateReceiptDate,
  validateReceiptReview,
} from '@/lib/receiptReview';

const items = [
  { item_name: 'Burger', price: 7, quantity: 1, calories: 800 },
  { item_name: 'Fries', price: 2, quantity: 2, calories: 300 },
];

describe('receipt review totals', () => {
  it('adds quantity-priced items, tax, and tip', () => {
    expect(sumLineItems(items)).toBe(11);
    expect(computedReceiptTotal(items, 1, 2)).toEqual({
      itemsTotal: 11,
      tax: 1,
      tip: 2,
      computedTotal: 14,
    });
  });

  it('flags a mismatch only when items are present', () => {
    expect(totalsMismatch(items, 1, 0, 8)).toBe(true);
    expect(totalsMismatch(items, 1, 0, 12)).toBe(false);
    expect(totalsMismatch([], 1, 0, 8)).toBe(false);
  });

  it('subtracts a preserved discount from the computed total', () => {
    expect(computedReceiptTotal(items, 1, 0, 2).computedTotal).toBe(10);
    expect(totalsMismatch(items, 1, 0, 10, 2)).toBe(false);
  });

  it('reconstructs tip from subtotal, tax, and total', () => {
    expect(impliedTip(7, 1, 10)).toBe(2);
  });

  it('reads a stored receipt date and ignores a timestamp', () => {
    expect(receiptDateInput('2026-12-29')).toBe('2026-12-29');
    expect(receiptDateInput('2026-12-29T18:00:00.000Z')).toBe('');
  });
});

describe('receipt review validation', () => {
  const base = {
    restaurantName: 'Gallery Grill',
    city: 'Austin',
    date: localCalendarDay(),
    subtotal: '7',
    tax: '1',
    tip: '0',
    total: '8',
    calories: '1600',
    items: [] as typeof items,
  };

  it('requires a restaurant and at least one item or a total', () => {
    expect(validateReceiptReview({ ...base, restaurantName: '' })).toBe('Enter a restaurant name');
    expect(validateReceiptReview({ ...base, total: '' })).toBe('Add at least one item or enter a total');
    expect(validateReceiptReview({ ...base, total: '', items })).toBeNull();
  });

  it('rejects negative amounts', () => {
    expect(validateReceiptReview({ ...base, tax: '-1' })).toBe('Amounts cannot be negative');
    expect(
      validateReceiptReview({
        ...base,
        items: [{ item_name: 'Burger', price: -1, quantity: 1, calories: 10 }],
      }),
    ).toBe('Amounts cannot be negative');
  });

  it('fills a missing total from items, tax, and tip', () => {
    const values = resolveReviewValues({ ...base, total: '', items, tax: '1', tip: '2' });
    expect(values.total).toBe(14);
    expect(values.subtotal).toBe(7);
  });
});

describe('receipt date validation', () => {
  const now = new Date(2026, 11, 29);

  it('allows a blank date', () => {
    expect(validateReceiptDate('', now)).toBeNull();
    expect(validateReceiptDate('   ', now)).toBeNull();
  });

  it('rejects an impossible calendar day', () => {
    expect(validateReceiptDate('2026-02-31', now)).toBe('Enter a real calendar date');
  });

  it('rejects a future date using the local calendar day', () => {
    expect(validateReceiptDate('2026-12-30', now)).toBe('Date cannot be in the future');
  });

  it('allows a date more than 1 year back and warns', () => {
    expect(validateReceiptDate('2025-12-28', now)).toBeNull();
    expect(receiptDateWarning('2023-02-04', now)).toMatch(/more than a year old/);
  });

  it('accepts today and a date exactly 1 year back', () => {
    expect(validateReceiptDate('2026-12-29', now)).toBeNull();
    expect(validateReceiptDate('2025-12-29', now)).toBeNull();
    expect(receiptDateWarning('2025-12-29', now)).toBeNull();
  });
});
