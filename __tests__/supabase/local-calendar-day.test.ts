import { readFileSync } from 'node:fs';
import path from 'node:path';

const sql = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229120000_local_calendar_day.sql'),
  'utf8',
);

describe('local calendar day migration', () => {
  it('adds a private time_zone column validated against pg_timezone_names', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS time_zone text/);
    expect(sql).toMatch(/pg_timezone_names/);
    expect(sql).toMatch(/invalid time zone/);
    const grant = sql.match(/GRANT SELECT \(([\s\S]*?)\) ON TABLE public\.users/)?.[1] ?? '';
    expect(grant).toMatch(/hidden_at/);
    expect(grant).not.toMatch(/time_zone/);
  });

  it('matches duplicates on the diner local day and keeps the same signature', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.find_possible_duplicate_receipts/);
    expect(sql).toMatch(/AT TIME ZONE public\.own_time_zone\(\)/);
    expect(sql).toMatch(/COALESCE\(\s*r\.receipt_date,/);
    expect(sql).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.find_possible_duplicate_receipts\(text, text, numeric, date, text, uuid\) TO authenticated/,
    );
  });

  it('awards consecutive-day badges from the diner local scan day', () => {
    expect(sql).toMatch(/created_at AT TIME ZONE COALESCE\(diner_zone, 'UTC'\)/);
    expect(sql).toMatch(/requirement_type = 'consecutive_days'/);
  });
});
