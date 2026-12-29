import { readFileSync } from 'node:fs';
import path from 'node:path';

const keys = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229100000_restaurant_city_keys.sql'),
  'utf8',
);
const indexes = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229101000_query_indexes.sql'),
  'utf8',
);

describe('restaurant and city key migration', () => {
  it('defines one SQL key for restaurants and cities and pins search_path', () => {
    expect(keys).toMatch(/CREATE OR REPLACE FUNCTION public\.restaurant_key/);
    expect(keys).toMatch(/CREATE OR REPLACE FUNCTION public\.city_key/);
    expect(keys).toMatch(/SET search_path = public, pg_temp/);
    expect(keys).toMatch(/GENERATED ALWAYS AS \(public\.restaurant_key\(restaurant_name\)\) STORED/);
    expect(keys).toMatch(/list_restaurant_spots\(\s*p_city text DEFAULT ''/);
    expect(keys).toMatch(/GRANT EXECUTE ON FUNCTION public\.list_restaurant_spots\(text, integer, integer\) TO anon, authenticated/);
    expect(keys).toMatch(/r\.total > 0/);
  });

  it('adds the indexes the receipt and crowd lookups need', () => {
    expect(indexes).toMatch(/idx_receipts_user_created/);
    expect(indexes).toMatch(/idx_receipts_restaurant_city_key/);
    expect(indexes).toMatch(/idx_item_price_history_keys/);
    expect(indexes).toMatch(/idx_item_medians_keys/);
  });
});
