import { spawnSync } from 'node:child_process';
import { loadSupabaseEnv } from './supabase-env.mjs';

const env = {
  ...process.env,
  ...loadSupabaseEnv(),
  EXPO_NO_TELEMETRY: '1',
  CI: process.env.CI ?? '',
};

const exported = spawnSync('npx', ['expo', 'export', '--platform', 'web'], {
  stdio: 'inherit',
  env,
});
if (exported.status !== 0) {
  process.exit(exported.status ?? 1);
}

const tested = spawnSync(
  'npx',
  ['playwright', 'test', '--config', 'playwright.config.ts'],
  { stdio: 'inherit', env }
);
process.exit(tested.status ?? 1);
