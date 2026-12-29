import {
  computedReceiptTotal,
  impliedTip,
  receiptDateInput,
  receiptDateToIso,
  resolveReviewValues,
  sumLineItems,
  totalsMismatch,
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

  it('reconstructs tip from subtotal, tax, and total', () => {
    expect(impliedTip(7, 1, 10)).toBe(2);
  });

  it('reads and writes a calendar date', () => {
    expect(receiptDateInput('2026-12-29T18:00:00.000Z')).toBe('2026-12-29');
    expect(receiptDateToIso('2026-12-28')).toBe('2026-12-28T12:00:00.000Z');
  });
});

describe('receipt review validation', () => {
  const base = {
    restaurantName: 'Gallery Grill',
    city: 'Austin',
    date: '2026-12-29',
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
