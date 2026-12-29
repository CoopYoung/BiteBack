import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229140000_city_country_leaderboards.sql'),
  'utf8',
);

describe('city and country leaderboard migration', () => {
  it('adds nullable country codes with a format check and no backfill', () => {
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS country TEXT/);
    expect(migration).toMatch(/users_country_format/);
    expect(migration).toMatch(/receipts_country_format/);
    expect(migration).toMatch(/\^\[A-Z\]\{2\}\$/);
    expect(migration).not.toMatch(/UPDATE public\.receipts[\s\S]*SET country/);
  });

  it('grants the read RPCs and keeps write helpers off the client', () => {
    expect(migration).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.list_scoped_diner_leaderboard\(TEXT, TEXT, INT, INT, TEXT, TEXT\)\s+TO anon, authenticated, service_role/,
    );
    expect(migration).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.list_scoped_restaurant_leaderboard\(TEXT, TEXT, INT, INT, TEXT, TEXT\)\s+TO anon, authenticated, service_role/,
    );
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.set_receipt_country\(\) TO service_role/);
    expect(migration).toMatch(/search_path = public, pg_temp/);
    expect(migration).toMatch(/is_user_hidden/);
    expect(migration).toMatch(/user_blocks/);
  });
});
