import { readFileSync } from 'node:fs';
import path from 'node:path';

function sql(name: string): string {
  return readFileSync(path.join(__dirname, '../../supabase/migrations', name), 'utf8');
}

describe('moderation follow-up migrations', () => {
  it('notifies the author once and keeps reporter identities out of the notice', () => {
    const notices = sql('20261229190000_moderation_notices.sql');
    expect(notices).toMatch(/content_author_notice_state/);
    expect(notices).toMatch(/You can appeal/);
    expect(notices).toMatch(/users_block_each_other/);
    expect(notices).toMatch(/GRANT EXECUTE ON FUNCTION public.set_content_hidden/);
    expect(notices).not.toMatch(/reporter_id/);
  });

  it('makes the action log append-only and moderator-readable', () => {
    const log = sql('20261229191000_moderation_actions.sql');
    expect(log).toMatch(/CREATE TABLE IF NOT EXISTS public\.moderation_actions/);
    expect(log).toMatch(/moderation_actions is append-only/);
    expect(log).toMatch(/Moderators can read the action log/);
    expect(log).toMatch(/list_moderation_actions/);
    expect(log).toMatch(/GRANT EXECUTE ON FUNCTION public.list_moderation_actions/);
  });

  it('stores one appeal per item and rate-limits inserts', () => {
    const appeals = sql('20261229192000_content_appeals.sql');
    expect(appeals).toMatch(/content_appeals_one_per_item/);
    expect(appeals).toMatch(/char_length\(reason\) BETWEEN 1 AND 500/);
    expect(appeals).toMatch(/'appeal'/);
    expect(appeals).toMatch(/Authors can read own appeals/);
    expect(appeals).toMatch(/GRANT EXECUTE ON FUNCTION public.submit_content_appeal/);
    expect(appeals).toMatch(/GRANT EXECUTE ON FUNCTION public.decide_content_appeal/);
    expect(appeals).not.toMatch(/GRANT EXECUTE ON FUNCTION public.submit_content_appeal.*anon/);
  });
});
