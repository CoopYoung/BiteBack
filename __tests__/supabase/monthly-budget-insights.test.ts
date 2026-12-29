import fs from 'node:fs';
import path from 'node:path';

const migration = fs.readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229170000_monthly_budget_insights.sql'),
  'utf8',
);

describe('monthly budget insights migration', () => {
  it('stores an owner-only budget with a positive amount and a sane max', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.user_budgets/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/monthly_amount > 0/);
    expect(migration).toMatch(/monthly_amount <= 100000/);
    expect(migration).toMatch(/GRANT SELECT ON TABLE public\.user_budgets TO authenticated/);
    expect(migration).not.toMatch(/GRANT INSERT ON TABLE public\.user_budgets TO authenticated/);
  });

  it('computes insights in an owner-only definer RPC with local month bounds', () => {
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.get_my_monthly_insights/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/auth\.uid\(\)/);
    expect(migration).toMatch(/own_time_zone\(\)/);
    expect(migration).toMatch(/r\.total > 0/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_my_monthly_insights\(date\) TO authenticated/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.set_my_monthly_budget\(numeric\) TO authenticated/);
    expect(migration).toMatch(
      /REVOKE ALL ON FUNCTION public\.get_my_monthly_insights\(date\) FROM PUBLIC, anon, authenticated/,
    );
  });
});
