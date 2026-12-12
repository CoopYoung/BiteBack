import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(
  join(__dirname, '../../supabase/migrations/20261212010000_item_price_history.sql'),
  'utf8'
);

describe('item price history migration', () => {
  it('stores a public weekly average keyed like item medians', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS item_price_history/);
    expect(migration).toMatch(
      /UNIQUE \(item_name, restaurant_name, city, week_start\)/
    );
    expect(migration).toMatch(/Anyone can read item price history/);
    expect(migration).not.toMatch(/FOR INSERT/);
  });

  it('fills history from line items and keeps the trigger on the receipt date', () => {
    expect(migration).toMatch(/CREATE TRIGGER record_price_history_on_line_item/);
    expect(migration).toMatch(/AFTER INSERT ON line_items/);
    expect(migration).toMatch(/date_trunc\('week', COALESCE\(created_at, now\(\)\)\)/);
    expect(migration).toMatch(/FROM line_items li/);
    expect(migration).toMatch(/SET search_path = public/);
    expect(migration).toMatch(/ON CONFLICT \(item_name, restaurant_name, city, week_start\) DO NOTHING/);
  });
});
