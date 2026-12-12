import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(
  join(__dirname, '../../supabase/migrations/20261211120000_fix_schema_gaps.sql'),
  'utf8'
);

describe('schema gap migration', () => {
  it('adds the city column the profile and leaderboard already use', () => {
    expect(migration).toMatch(/ALTER TABLE users ADD COLUMN IF NOT EXISTS city TEXT/);
  });

  it('lets authenticated users read profiles and posts', () => {
    expect(migration).toMatch(/Authenticated users can read public profiles/);
    expect(migration).toMatch(/Authenticated users can read posts/);
  });

  it('matches the item median upsert to a column unique index', () => {
    expect(migration).toMatch(
      /CREATE UNIQUE INDEX idx_item_medians_unique\s+ON item_medians \(item_name, restaurant_name, city\)/
    );
    expect(migration).toMatch(/ON CONFLICT \(item_name, restaurant_name, city\)/);
  });

  it('updates stats before awarding badges and covers rank, streak, and shares', () => {
    expect(migration).toMatch(/CREATE TRIGGER receipt_after_a_stats/);
    expect(migration).toMatch(/CREATE TRIGGER receipt_after_b_badges/);
    expect(migration).toMatch(/CREATE TRIGGER check_badges_on_post/);
    expect(migration).toMatch(/requirement_type = 'rank'/);
    expect(migration).toMatch(/requirement_type = 'consecutive_days'/);
    expect(migration).toMatch(/requirement_type = 'shares'/);
  });

  it('pins search_path and exposes delete_own_account to the signed-in user', () => {
    expect(migration).toContain('SET search_path = public');
    expect(migration).toMatch(/FUNCTION delete_own_account\(\)/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION delete_own_account\(\) TO authenticated/);
  });
});
