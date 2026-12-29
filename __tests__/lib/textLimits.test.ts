import {
  CAPTION_MAX,
  CITY_MAX,
  DISPLAY_NAME_MAX,
  ITEM_NAME_MAX,
  RESTAURANT_NAME_MAX,
  USERNAME_MAX,
  clipText,
  requireBoundedText,
} from '@/lib/textLimits';
import { validateReceiptReview } from '@/lib/receiptReview';

describe('text limits', () => {
  it('matches the database CHECK caps', () => {
    expect(USERNAME_MAX).toBe(64);
    expect(DISPLAY_NAME_MAX).toBe(64);
    expect(CITY_MAX).toBe(80);
    expect(RESTAURANT_NAME_MAX).toBe(80);
    expect(ITEM_NAME_MAX).toBe(80);
    expect(CAPTION_MAX).toBe(280);
  });

  it('trims and clips text to the cap', () => {
    expect(clipText('  Ada  ', DISPLAY_NAME_MAX)).toBe('Ada');
    expect(clipText('x'.repeat(90), RESTAURANT_NAME_MAX)).toHaveLength(RESTAURANT_NAME_MAX);
  });

  it('rejects empty or oversized profile names', () => {
    expect(() => requireBoundedText('  ', 64, 'empty', 'long')).toThrow('empty');
    expect(() => requireBoundedText('n'.repeat(65), 64, 'empty', 'long')).toThrow('long');
    expect(requireBoundedText(' Ada ', 64, 'empty', 'long')).toBe('Ada');
  });

  it('rejects a restaurant or item name past the receipt cap', () => {
    const base = {
      restaurantName: 'Taco Stand',
      city: 'Austin',
      date: '',
      subtotal: '8',
      tax: '0',
      tip: '0',
      total: '8',
      calories: '800',
      items: [{ item_name: 'Taco', price: 8, quantity: 1, calories: 800 }],
    };
    expect(validateReceiptReview({ ...base, restaurantName: 'R'.repeat(81) })).toBe(
      'Restaurant name is too long',
    );
    expect(
      validateReceiptReview({
        ...base,
        items: [{ item_name: 'I'.repeat(81), price: 8, quantity: 1, calories: 800 }],
      }),
    ).toBe('Item name is too long');
  });
});
