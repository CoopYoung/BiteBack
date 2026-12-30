import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { createTestUser, removeUser, signOutApi, type TestUser } from './helpers';

function connectionArgs(): { args: string[]; env: NodeJS.ProcessEnv } {
  const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
  const values: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/);
    if (!match) continue;
    values[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  if (!values.DB_URL) throw new Error('supabase status did not return DB_URL');
  const url = new URL(values.DB_URL);
  return {
    args: [
      '-h', url.hostname, '-p', url.port,
      '-U', decodeURIComponent(url.username),
      '-d', url.pathname.replace(/^\//, ''),
      '-t', '-A', '-v', 'ON_ERROR_STOP=1',
    ],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
  };
}

function query(sql: string): string {
  const { args, env } = connectionArgs();
  return execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8', env }).trim();
}

const DENYLIST = '^(refresh_|snapshot_|cleanup_|apply_.*grant|sync_|recalculate_|record_|reset_|notify_|lock_|enforce_|normalize_|prepare_|purge_|auto_hide_|set_content_hidden|content_target_owner|require_moderator|bitter_refresh_|delete_receipt_children|check_and_award_badges|meal_rating_visible|consume_receipt_scan|refund_receipt_scan|handle_new_auth_user|oauth_username_from_email|oauth_display_name_from_meta)';

describe('security catalog', () => {
  it('enables RLS on every public table', () => {
    const missing = query(`
      SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND NOT c.relrowsecurity
      ORDER BY 1
    `);
    expect(missing).toBe('');
  });

  it('pins search_path on every SECURITY DEFINER function in public', () => {
    const missing = query(`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      LEFT JOIN pg_depend dep
        ON dep.objid = p.oid
       AND dep.deptype = 'e'
       AND dep.classid = 'pg_proc'::regclass
      WHERE n.nspname = 'public'
        AND dep.objid IS NULL
        AND p.prosecdef
        AND (
          p.proconfig IS NULL
          OR NOT EXISTS (
            SELECT 1 FROM unnest(p.proconfig) AS cfg
            WHERE cfg LIKE 'search_path=%'
              AND cfg LIKE '%pg_temp%'
          )
        )
      ORDER BY 1
    `);
    expect(missing).toBe('');
  });

  it('denies anon and authenticated EXECUTE on refresh, snapshot, cleanup, and admin helpers', () => {
    const leaked = query(`
      SELECT role_name || ':' || p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      LEFT JOIN pg_depend dep
        ON dep.objid = p.oid
       AND dep.deptype = 'e'
       AND dep.classid = 'pg_proc'::regclass
      CROSS JOIN (VALUES ('anon'), ('authenticated')) AS roles(role_name)
      WHERE n.nspname = 'public'
        AND dep.objid IS NULL
        AND p.proname ~ '${DENYLIST}'
        AND has_function_privilege(role_name, p.oid, 'EXECUTE')
      ORDER BY 1
    `);
    expect(leaked).toBe('');
  });

  it('does not grant TRUNCATE, REFERENCES, or TRIGGER to anon or authenticated', () => {
    const extra = query(`
      SELECT grantee || ':' || table_name || ':' || privilege_type
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND grantee IN ('anon', 'authenticated')
        AND privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER')
      ORDER BY 1
    `);
    expect(extra).toBe('');
  });
});

describe('security writes', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects an oversized display name and a client score rewrite', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);

    const { error: nameError } = await diner.client
      .from('users')
      .update({ display_name: 'N'.repeat(65) })
      .eq('id', diner.id);
    expect(nameError).not.toBeNull();

    const { error: scoreError } = await diner.client
      .from('users')
      .update({ best_value_score: 9999, total_scans: 40 })
      .eq('id', diner.id);
    expect(scoreError).not.toBeNull();

    const anon = createClient(
      process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { error: hideError } = await anon.rpc('set_content_hidden', {
      p_target_type: 'user',
      p_target_id: diner.id,
      p_hidden: true,
    });
    expect(hideError).not.toBeNull();
  });
});
