import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229130000_security_hardening.sql'),
  'utf8',
);

describe('security hardening migration', () => {
  it('truncates oversized text before adding CHECK constraints', () => {
    expect(migration).toMatch(/DROP CONSTRAINT IF EXISTS users_username_key/);
    expect(migration).toMatch(/ADD CONSTRAINT users_username_key UNIQUE \(username\)/);
    expect(migration).toMatch(/left\(username, 64\)/);
    expect(migration).toMatch(/users_display_name_len/);
    expect(migration).toMatch(/users_bio_len/);
    expect(migration).toMatch(/posts_caption_len/);
    expect(migration).toMatch(/receipts_restaurant_name_len/);
    expect(migration).toMatch(/line_items_item_name_len/);
  });

  it('revokes client TRUNCATE and locks derived profile stats', () => {
    expect(migration).toMatch(/REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated/);
    expect(migration).toMatch(/lock_profile_stats/);
    expect(migration).toMatch(/app\.stats_write/);
  });

  it('keeps refresh and hide helpers off the client roles', () => {
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.list_leaderboard/);
    expect(migration).toMatch(/refresh_bitter_scores_compute/);
    expect(migration).not.toMatch(/CREATE TEMP TABLE bitter_receipts/);
  });
});
