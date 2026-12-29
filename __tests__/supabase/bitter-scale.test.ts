import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229123000_bitter_scale.sql'),
  'utf8',
);

describe('bitter scale migration', () => {
  it('stores public aggregates, pins search_path, and documents hidden-only inputs', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.restaurant_bitter_scores/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.item_bitter_scores/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/refresh_bitter_scores/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/search_path = public, pg_temp/);
    expect(migration).toMatch(/is_user_hidden/);
    expect(migration).toMatch(/stored score cannot honor them/);
    expect(migration).toMatch(/bitter_prior_weight/);
    expect(migration).toMatch(/GRANT SELECT ON TABLE public\.restaurant_bitter_scores TO anon, authenticated/);
  });
});
