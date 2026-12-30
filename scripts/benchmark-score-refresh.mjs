#!/usr/bin/env node
/**
 * Seed a realistic receipt volume and time score refresh.
 * Not run in CI. Requires a local Supabase stack.
 *
 *   node scripts/benchmark-score-refresh.mjs
 *   node scripts/benchmark-score-refresh.mjs --receipts 30000,100000
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { loadSupabaseEnv } from './supabase-env.mjs';

function dbUrl() {
  const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
  for (const line of raw.split('\n')) {
    const match = line.match(/^(?:export\s+)?DB_URL=(?:"([^"]*)"|'([^']*)'|(.*))$/);
    if (match) return match[1] ?? match[2] ?? match[3] ?? '';
  }
  throw new Error('supabase status did not return DB_URL');
}

function psql(sql) {
  const result = spawnSync(
    'psql',
    [dbUrl(), '-v', 'ON_ERROR_STOP=1', '-X', '-q', '-t', '-A', '-c', sql],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'psql failed');
  }
  return (result.stdout || '').trim();
}

function psqlFile(file, vars) {
  const args = [dbUrl(), '-v', 'ON_ERROR_STOP=1', '-X', '-f', file];
  for (const [key, value] of Object.entries(vars)) {
    args.splice(args.length - 2, 0, '-v', `${key}=${value}`);
  }
  const result = spawnSync('psql', args, { encoding: 'utf8', stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`seed failed for ${file}`);
  }
}

function timeSql(label, sql) {
  const started = Date.now();
  psql(sql);
  const ms = Date.now() - started;
  console.log(`${label}: ${ms} ms`);
  return ms;
}

function parseReceipts() {
  const flag = process.argv.find((arg) => arg.startsWith('--receipts='));
  const raw = flag ? flag.slice('--receipts='.length) : '30000,100000';
  return raw.split(',').map((part) => {
    const n = Number(part);
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error(`invalid receipt count: ${part}`);
    }
    return n;
  });
}

loadSupabaseEnv();

const hasIncremental = psql(`
  SELECT COUNT(*) FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'refresh_bitter_scores_incremental'
`) !== '0';

for (const receipts of parseReceipts()) {
  console.log(`\n=== ${receipts} receipts ===`);
  psqlFile('scripts/seed-score-refresh.sql', { receipts: String(receipts) });

  timeSql('full refresh_bitter_scores()', 'SELECT public.refresh_bitter_scores();');
  if (hasIncremental) {
    timeSql('full rebuild refresh_bitter_scores_full()', 'SELECT public.refresh_bitter_scores_full();');
    psql(`SELECT public.sync_bitter_score_dirty(ARRAY['austin']);`);
    timeSql(
      'incremental refresh_bitter_scores_incremental()',
      'SELECT public.refresh_bitter_scores_incremental();',
    );
  }
}
