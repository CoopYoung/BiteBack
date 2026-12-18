import { execSync } from 'node:child_process';

/**
 * Read the local Supabase CLI status and return the public env vars tests need.
 * Keys stay in the process environment. They are the local demo keys, not
 * project secrets, and this file does not print them.
 */
export function loadSupabaseEnv() {
  let raw;
  try {
    raw = execSync('supabase status -o env', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const stderr = error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : '';
    throw new Error(
      `Local Supabase is not running. Start it with \`npx supabase start\`.\n${stderr}`
    );
  }

  const env = {};
  for (const line of raw.split('\n')) {
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/);
    if (!match) continue;
    env[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }

  if (!env.API_URL || !env.ANON_KEY || !env.SERVICE_ROLE_KEY) {
    throw new Error('supabase status did not return API_URL, ANON_KEY, and SERVICE_ROLE_KEY.');
  }

  return {
    EXPO_PUBLIC_SUPABASE_URL: env.API_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: env.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: env.SERVICE_ROLE_KEY,
  };
}
