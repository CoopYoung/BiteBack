import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261230120000_score_refresh_scale.sql'),
  'utf8',
);

describe('score refresh scale migration', () => {
  it('keeps a full rebuild, incremental dirty cities, and saved-item alerts', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.bitter_score_dirty_cities/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/refresh_bitter_scores_full/);
    expect(migration).toMatch(/refresh_bitter_scores_incremental/);
    expect(migration).toMatch(/generate_saved_item_alerts/);
    expect(migration).toMatch(/clock_timestamp\(\)/);
    expect(migration).toMatch(/pg_try_advisory_xact_lock\(872314, 1\)/);
    expect(migration).toMatch(/last_refresh_bitter_scores/);
    expect(migration).toMatch(/bitter_percentile_rank/);
    expect(migration).toMatch(/Leave their dirty marks so a later refresh rebuilds them/);
    const combined = readFileSync(
      path.join(__dirname, '../../supabase/migrations/20261230149000_ops_health_score_refresh_precheck.sql'),
      'utf8',
    );
    expect(combined).toMatch(/last_refresh_bitter_scores/);
    expect(combined).toMatch(/precheck_passed/);
    expect(combined).toMatch(/score_refresh_stale/);
    expect(migration).toMatch(/search_path = public, pg_temp/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public.refresh_bitter_scores_full\(\) TO service_role/);
    expect(migration).toMatch(
      /REVOKE ALL ON FUNCTION public.refresh_bitter_scores_incremental\(\) FROM PUBLIC, anon, authenticated/,
    );
  });
});
