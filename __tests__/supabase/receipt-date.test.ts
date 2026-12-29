import { readFileSync } from 'node:fs';
import path from 'node:path';

const sql = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229104000_receipt_date.sql'),
  'utf8',
);

describe('receipt date migration', () => {
  it('adds receipt_date and matches duplicates on the reviewed day', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS receipt_date date/);
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.find_possible_duplicate_receipts/);
    expect(sql).toMatch(/COALESCE\(r\.receipt_date, \(r\.created_at AT TIME ZONE 'UTC'\)::date\) = p_day/);
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.find_possible_duplicate_receipts\(text, text, numeric, date, text, uuid\) TO authenticated/,
    );
  });
});
