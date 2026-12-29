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

  it('stores a null actor when a deleted moderator cannot be referenced', () => {
    const deletion = sql('20261229193000_moderation_log_account_delete.sql');
    expect(deletion).toMatch(/actor := NULL/);
    expect(deletion).toMatch(/NOT EXISTS/);
  });

  it('labels a moderator hide and returns log actor and target details', () => {
    const details = sql('20261229194000_moderation_notice_and_log_details.sql');
    expect(details).toMatch(/was hidden by a moderator/);
    expect(details).toMatch(/another reason/);
    expect(details).toMatch(/actor_name TEXT/);
    expect(details).toMatch(/target_preview TEXT/);
  });

  it('records automatic hides apart from a deleted moderator', () => {
    const automatic = sql('20261229231000_moderation_action_automatic.sql');
    expect(automatic).toMatch(/automatic BOOLEAN NOT NULL DEFAULT false/);
    expect(automatic).toMatch(/actor_deleted BOOLEAN NOT NULL DEFAULT false/);
    expect(automatic).toMatch(/is_automatic BOOLEAN := p_actor IS NULL/);
    expect(automatic).toMatch(/COUNT\(DISTINCT r\.reporter_id\)/);
    expect(automatic).toMatch(/Historical backfill limitation/);
    expect(automatic).toMatch(
      /DISABLE TRIGGER prevent_moderation_action_update;[\s\S]*UPDATE public\.moderation_actions[\s\S]*ENABLE TRIGGER prevent_moderation_action_update;/
    );
    expect(automatic).toMatch(/GRANT EXECUTE ON FUNCTION public.list_moderation_actions.*authenticated/);
  });
});
