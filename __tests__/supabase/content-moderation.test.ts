import { readFileSync } from 'node:fs';
import path from 'node:path';

function sql(name: string): string {
  return readFileSync(path.join(__dirname, '../../supabase/migrations', name), 'utf8');
}

describe('content moderation migrations', () => {
  it('hides reported rows from public reads and review summaries', () => {
    const hidden = sql('20261229110000_content_hidden.sql');
    expect(hidden).toMatch(/ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ/);
    expect(hidden).toMatch(/r\.hidden_at IS NULL/);
    expect(hidden).toMatch(/u\.hidden_at IS NULL/);
    expect(hidden).toMatch(/app\.moderation_write/);
  });

  it('stores reports, blocks self-reports, and auto-hides at the SQL threshold', () => {
    const reports = sql('20261229111000_content_reports.sql');
    expect(reports).toMatch(/CREATE TABLE IF NOT EXISTS public\.content_reports/);
    expect(reports).toMatch(/content_reports_one_open_idx/);
    expect(reports).toMatch(/Cannot report your own content/);
    expect(reports).toMatch(/SELECT 3;/);
    expect(reports).toMatch(/'report'/);
  });

  it('locks the moderator role and denies other callers', () => {
    const roles = sql('20261229112000_moderator_roles.sql');
    expect(roles).toMatch(/CREATE TABLE IF NOT EXISTS public\.user_roles/);
    expect(roles).toMatch(/permission denied/);
    expect(roles).toMatch(/list_open_content_reports/);
    expect(roles).toMatch(/SET search_path = public, pg_temp/);
  });

  it('checks hidden authors through a definer helper and resets the moderation flag', () => {
    const visibility = sql('20261229114000_hidden_author_visibility.sql');
    expect(visibility).toMatch(/CREATE OR REPLACE FUNCTION public\.is_user_hidden/);
    expect(visibility).toMatch(/SECURITY DEFINER/);
    expect(visibility).toMatch(/NOT public\.is_user_hidden/);
    expect(visibility).toMatch(/set_config\('app\.moderation_write', 'off', true\)/);
    expect(visibility).toMatch(/REVOKE UPDATE \(hidden_at\)/);
  });
});
