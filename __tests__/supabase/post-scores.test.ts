import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218040000_post_scores.sql'),
  'utf8'
);

describe('post score migration', () => {
  it('copies the author score and ignores a client value', () => {
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS calories_per_dollar numeric/);
    expect(migration).toMatch(/NEW\.calories_per_dollar := NULL/);
    expect(migration).toMatch(/receipts\.user_id = NEW\.user_id/);
    expect(migration).toMatch(/receipts\.total > 0/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.snapshot_post_score\(\) FROM PUBLIC/);
  });
});
