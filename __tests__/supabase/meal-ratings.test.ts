import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229122000_meal_ratings.sql'),
  'utf8',
);

describe('meal ratings migration', () => {
  it('stores private ratings, derives keys, and publishes aggregates', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.meal_ratings/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/prepare_meal_rating/);
    expect(migration).toMatch(/You can only rate your own receipt/);
    expect(migration).toMatch(/Save the receipt before rating it/);
    expect(migration).toMatch(/get_restaurant_rating_summary/);
    expect(migration).toMatch(/get_item_rating_summaries/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/search_path = public, pg_temp/);
    expect(migration).toMatch(/is_user_hidden/);
    expect(migration).toMatch(/user_blocks/);
    expect(migration).toMatch(/write_kind := 'rating'/);
    expect(migration).toMatch(/meal_ratings_restaurant_city_idx/);
    expect(migration).toMatch(/meal_ratings_restaurant_city_item_idx/);
  });
});
