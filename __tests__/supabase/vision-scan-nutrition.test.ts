import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229180000_vision_scan_nutrition.sql'),
  'utf8',
);

describe('vision scan nutrition migration', () => {
  it('adds owner-only scan counts and an authenticated nutrition cache', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.scan_daily_counts/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.nutrition_lookups/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/GRANT SELECT ON TABLE public\.scan_daily_counts TO authenticated/);
    expect(migration).toMatch(/GRANT SELECT ON TABLE public\.nutrition_lookups TO authenticated/);
    expect(migration).not.toMatch(/GRANT INSERT ON TABLE public\.scan_daily_counts TO authenticated/);
    expect(migration).not.toMatch(/GRANT INSERT ON TABLE public\.nutrition_lookups TO authenticated/);
  });

  it('keeps quota and cache writes on service_role with a pinned search_path', () => {
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.consume_scan_quota/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.consume_scan_quota\(uuid\) TO service_role/);
    expect(migration).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.consume_scan_quota\(uuid\) TO authenticated/);
    expect(migration).not.toMatch(/TO anon/);
  });
});
