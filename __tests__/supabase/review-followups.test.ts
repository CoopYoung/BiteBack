import { readFileSync } from 'node:fs';
import path from 'node:path';

function migration(name: string): string {
  return readFileSync(path.join(__dirname, '../../supabase/migrations', name), 'utf8');
}

describe('review follow-up migrations', () => {
  it('locks the rate-limit check and prunes rows outside the window', () => {
    const sql = migration('20261229090000_write_rate_limit_lock.sql');
    expect(sql).toMatch(/pg_advisory_xact_lock/);
    expect(sql).toMatch(/DELETE FROM public\.write_events/);
    expect(sql).toMatch(/interval '1 hour'/);
    expect(sql).toMatch(/SET search_path = public, pg_temp/);
  });

  it('indexes notification cleanup and drops unread alerts when the action is undone', () => {
    const sql = migration('20261229091000_notification_followups.sql');
    expect(sql).toMatch(/notifications_actor_id_idx/);
    expect(sql).toMatch(/notifications_post_id_idx/);
    expect(sql).toMatch(/notifications_dedupe_idx/);
    expect(sql).toMatch(/read_at IS NULL/);
    expect(sql).toMatch(/AFTER DELETE ON public\.post_likes/);
    expect(sql).toMatch(/AFTER DELETE ON public\.post_comments/);
    expect(sql).toMatch(/AFTER DELETE ON public\.user_follows/);
  });

  it('locks premium for every role except service_role', () => {
    const sql = migration('20261229092000_lock_premium_roles.sql');
    expect(sql).toMatch(/auth\.role\(\) IS DISTINCT FROM 'service_role'/);
    expect(sql).toMatch(/NEW\.is_premium := OLD\.is_premium/);
  });

  it('returns distinct scored restaurant names for the caller', () => {
    const sql = migration('20261229093000_scanned_restaurant_names.sql');
    expect(sql).toMatch(/list_scanned_restaurant_names/);
    expect(sql).toMatch(/total > 0/);
    expect(sql).toMatch(/SELECT DISTINCT/);
  });

  it('hides private profile columns and exposes the owner row through an RPC', () => {
    const sql = migration('20261229094000_private_profile_columns.sql');
    expect(sql).toMatch(/REVOKE SELECT ON TABLE public\.users FROM anon, authenticated/);
    expect(sql).toMatch(/bio,/);
    expect(sql).not.toMatch(/GRANT SELECT \([\s\S]*\bbio\b/);
    expect(sql).toMatch(/get_own_profile/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.get_own_profile\(\) TO authenticated/);
  });
});
