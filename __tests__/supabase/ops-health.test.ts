import { readFileSync } from 'node:fs';
import path from 'node:path';

function sql(): string {
  return readFileSync(
    path.join(__dirname, '../../supabase/migrations/20261230040000_ops_health.sql'),
    'utf8',
  );
}

describe('ops health migration', () => {
  it('adds job runs, refunds, and a role-checked aggregate RPC', () => {
    const migration = sql();
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.ops_job_runs/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.receipt_scan_refunds/);
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.get_ops_health/);
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/role IN \('moderator', 'admin'\)/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_ops_health\(integer\) TO authenticated, service_role/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.get_ops_health\(integer\) FROM PUBLIC, anon, authenticated/);
    expect(migration).toMatch(/ops_health_redact/);
    expect(migration).not.toMatch(/FROM public\.users[\s\S]*SELECT \*/);
    expect(migration).not.toMatch(/err\.stack/);
    expect(migration).not.toMatch(/err\.user_id/);
  });
});
