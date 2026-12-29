import { spawnSync } from 'node:child_process';
import { loadSupabaseEnv } from './supabase-env.mjs';

const env = {
  ...process.env,
  ...loadSupabaseEnv(),
  EXPO_NO_TELEMETRY: '1',
  CI: process.env.CI ?? '',
};

const exported = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--clear'], {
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
if (tested.status !== 0) {
  process.exit(tested.status ?? 1);
}

const demoEnv = {
  ...env,
  EXPO_PUBLIC_DEMO: '1',
  EXPO_PUBLIC_SKIP_ONBOARDING: '1',
  E2E_PORT: process.env.E2E_DEMO_PORT ?? '8090',
};

const demoExported = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--clear'], {
  stdio: 'inherit',
  env: demoEnv,
});
if (demoExported.status !== 0) {
  process.exit(demoExported.status ?? 1);
}

const demoTested = spawnSync(
  'npx',
  ['playwright', 'test', '--config', 'playwright.demo.config.ts'],
  { stdio: 'inherit', env: demoEnv },
);
process.exit(demoTested.status ?? 1);
