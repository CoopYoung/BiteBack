import { spawnSync } from 'node:child_process';
import { loadSupabaseEnv } from './supabase-env.mjs';

const env = { ...process.env, ...loadSupabaseEnv() };
const result = spawnSync(
  'npx',
  ['jest', '--config', 'integration/jest.config.ts', '--watchAll=false', '--runInBand', ...process.argv.slice(2)],
  { stdio: 'inherit', env }
);

process.exit(result.status ?? 1);
