import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218100000_lock_premium.sql'),
  'utf8'
);

describe('premium lock migration', () => {
  it('keeps a diner from granting themselves premium', () => {
    expect(migration).toMatch(/auth\.role\(\) = 'authenticated'/);
    expect(migration).toMatch(/NEW\.is_premium := false/);
    expect(migration).toMatch(/NEW\.is_premium := OLD\.is_premium/);
    expect(migration).toMatch(/BEFORE INSERT OR UPDATE ON public\.users/);
  });
});
