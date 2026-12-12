import { execFileSync } from 'node:child_process';

interface FunctionConfig {
  name: string;
  config: string;
}

function connectionArgs(): { args: string[]; env: NodeJS.ProcessEnv } {
  const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
  const values: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/);
    if (!match) continue;
    values[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  if (!values.DB_URL) {
    throw new Error('supabase status did not return DB_URL');
  }
  const url = new URL(values.DB_URL);
  return {
    args: [
      '-h',
      url.hostname,
      '-p',
      url.port,
      '-U',
      decodeURIComponent(url.username),
      '-d',
      url.pathname.replace(/^\//, ''),
      '-t',
      '-A',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
  };
}

function query(sql: string): string {
  const { args, env } = connectionArgs();
  return execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8', env }).trim();
}

function publicFunctions(): FunctionConfig[] {
  const sql = `
    SELECT p.proname || '|' || coalesce(p.proconfig::text, '')
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    LEFT JOIN pg_depend dep
      ON dep.objid = p.oid
     AND dep.deptype = 'e'
     AND dep.classid = 'pg_proc'::regclass
    WHERE n.nspname = 'public'
      AND dep.objid IS NULL
      AND p.prokind = 'f'
    ORDER BY p.proname
  `;
  const raw = query(sql);
  if (!raw) return [];
  return raw.split('\n').map((row) => {
    const pipe = row.indexOf('|');
    return { name: row.slice(0, pipe), config: row.slice(pipe + 1) };
  });
}

function hasFixedSearchPath(config: string): boolean {
  // proconfig is a text[]. A value that contains a comma is stored as
  // {"search_path=public, pg_temp"}.
  const normalized = config.replace(/[{}"]/g, '');
  const marker = 'search_path=';
  const start = normalized.indexOf(marker);
  if (start === -1) return false;
  const value = normalized.slice(start + marker.length).trim();
  if (value === '') return true;
  return value.split(',').map((part) => part.trim()).includes('pg_temp');
}

describe('function search_path', () => {
  it('pins search_path on every function in public', () => {
    const functions = publicFunctions();
    expect(functions.map((fn) => fn.name)).toEqual(
      expect.arrayContaining([
        'recalculate_user_stats',
        'check_and_award_badges',
        'refresh_leaderboard_ranks',
        'update_item_medians',
        'update_updated_at',
        'delete_own_account',
        'record_item_price_history',
        'normalize_restaurant_review',
        'normalize_item_tag',
        'normalize_item_tag_vote',
        'sync_item_tag_vote_counts',
        'list_restaurant_spots',
        'delete_receipt_image',
      ])
    );

    const unfixed = functions.filter((fn) => !hasFixedSearchPath(fn.config));
    expect(unfixed).toEqual([]);
  });
});
