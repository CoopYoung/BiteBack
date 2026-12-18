import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218060000_restaurant_favorites.sql'),
  'utf8'
);

describe('restaurant favorites migration', () => {
  it('keeps one saved restaurant per diner and normalizes the name', () => {
    expect(migration).toMatch(/PRIMARY KEY \(user_id, restaurant_key\)/);
    expect(migration).toMatch(/USING \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/WITH CHECK \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/NEW\.restaurant_key := LOWER\(NEW\.restaurant_name\)/);
    expect(migration).toMatch(/Restaurant name is required/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.normalize_restaurant_favorite\(\) FROM PUBLIC/);
  });
});
