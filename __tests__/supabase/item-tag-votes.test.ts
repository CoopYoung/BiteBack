import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(
  join(__dirname, '../../supabase/migrations/20261212030000_item_tag_votes.sql'),
  'utf8'
);

describe('item tag vote migration', () => {
  it('records one vote per user and exposes a public tally', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS item_tag_votes/);
    expect(migration).toMatch(/UNIQUE \(user_id, item_name, restaurant_name, tag\)/);
    expect(migration).toMatch(/COUNT\(DISTINCT user_id\)/);
    expect(migration).toMatch(/CHECK \(vote IN \(-1, 1\)\)/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS item_tag_tallies/);
    expect(migration).toMatch(/Anyone can read item tag tallies/);
    expect(migration).toMatch(/Users can cast own tag votes/);
    expect(migration).toMatch(/auth\.uid\(\) = user_id/);
  });

  it('resets counters from votes and only lets the receipt owner insert a tag', () => {
    expect(migration).toMatch(/FUNCTION sync_item_tag_vote_counts/);
    expect(migration).toMatch(/CREATE TRIGGER sync_tag_votes/);
    expect(migration).toMatch(/up_votes = 0/);
    expect(migration).toMatch(/receipts\.user_id = auth\.uid\(\)/);
    expect(migration).toMatch(/SET search_path = public/);
    expect(migration).toMatch(/char_length\(NEW\.tag\) > 24/);
  });
});
