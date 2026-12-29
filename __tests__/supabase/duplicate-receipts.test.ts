import { readFileSync } from 'node:fs';
import path from 'node:path';

const sql = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229103000_duplicate_receipts.sql'),
  'utf8',
);

describe('duplicate receipt migration', () => {
  it('stores a nullable image hash and looks up the caller\'s receipts', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS image_hash text/);
    expect(sql).toMatch(/idx_receipts_user_image_hash/);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.find_possible_duplicate_receipts/);
    expect(sql).toMatch(/SECURITY INVOKER/);
    expect(sql).toMatch(/SET search_path = public, pg_temp/);
    expect(sql).toMatch(/r\.user_id = auth\.uid\(\)/);
    expect(sql).toMatch(/r\.total > 0/);
    expect(sql).toMatch(/AT TIME ZONE 'UTC'/);
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.find_possible_duplicate_receipts\(text, text, numeric, date, text, uuid\) TO authenticated/,
    );
  });
});
