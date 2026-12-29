import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261230050000_dish_detail.sql'),
  'utf8',
);

describe('dish detail migration', () => {
  it('adds a viewer-aware dish RPC, weekly item snapshots, and least-privilege grants', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.item_bitter_score_weeks/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.get_dish_detail/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/search_path = public, pg_temp/);
    expect(migration).toMatch(/viewer_blocked_ids/);
    expect(migration).toMatch(/score_excluded/);
    expect(migration).toMatch(/bitter_user_receipt_cap/);
    expect(migration).toMatch(/bitter_user_rating_cap/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_dish_detail\(text, text, text\) TO authenticated, service_role/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.get_dish_detail\(text, text, text\) FROM PUBLIC, anon/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.snapshot_item_bitter_score_weeks\(text\[\]\) FROM PUBLIC, anon, authenticated/);
  });
});
