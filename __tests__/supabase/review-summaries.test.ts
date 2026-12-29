import { readFileSync } from 'node:fs';
import path from 'node:path';

const sql = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229102000_review_summaries.sql'),
  'utf8',
);

describe('review summary migration', () => {
  it('adds city_key and a summary function keyed by restaurant and city', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS city_key text/);
    expect(sql).toMatch(/GENERATED ALWAYS AS \(public\.city_key\(city\)\) STORED/);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.get_restaurant_review_summary/);
    expect(sql).toMatch(/SET search_path = public, pg_temp/);
    expect(sql).toMatch(/SECURITY INVOKER/);
    expect(sql).toMatch(/rating_5 integer/);
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.get_restaurant_review_summary\(text, text\) TO anon, authenticated/,
    );
  });
});
