import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229100000_restaurant_city_keys.sql'),
  'utf8',
);

const samples = [
  'Chipotle',
  'chipotle ',
  'CHIPOTLE  Mexican Grill',
  '  Taco   Bell ',
  'Austin',
  'austin',
  ' New  York ',
  '   ',
  '',
];

describe('restaurant and city keys', () => {
  it('collapses case and spacing into one restaurant key', () => {
    expect(restaurantKey('Chipotle')).toBe('chipotle');
    expect(restaurantKey('chipotle ')).toBe('chipotle');
    expect(restaurantKey('CHIPOTLE  Mexican Grill')).toBe('chipotle mexican grill');
    expect(restaurantKey('  Taco   Bell ')).toBe('taco bell');
    expect(restaurantKey('   ')).toBe('');
  });

  it('matches cities without regard to case or extra spaces', () => {
    expect(cityKey('Austin')).toBe('austin');
    expect(cityKey(' austin ')).toBe('austin');
    expect(cityKey('New  York')).toBe('new york');
    expect(cityKey(null)).toBe('');
    expect(cityKey('   ')).toBe('');
  });

  it('keeps the TypeScript helpers in sync with the SQL functions', () => {
    expect(migration).toMatch(
      /SELECT LOWER\(REGEXP_REPLACE\(BTRIM\(COALESCE\(p_name, ''\)\), '\\s\+', ' ', 'g'\)\);/,
    );
    expect(migration).toMatch(
      /SELECT LOWER\(REGEXP_REPLACE\(BTRIM\(COALESCE\(p_city, ''\)\), '\\s\+', ' ', 'g'\)\);/,
    );
    for (const sample of samples) {
      expect(restaurantKey(sample)).toBe(sample.trim().toLowerCase().replace(/\s+/g, ' '));
      expect(cityKey(sample)).toBe(sample.trim().toLowerCase().replace(/\s+/g, ' '));
    }
  });
});
