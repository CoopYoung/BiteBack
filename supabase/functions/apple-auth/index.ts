import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

interface AppleBody {
  action?: unknown;
  authorizationCode?: unknown;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function appleEnv() {
  return {
    APPLE_TEAM_ID: Deno.env.get('APPLE_TEAM_ID') ?? '',
    APPLE_KEY_ID: Deno.env.get('APPLE_KEY_ID') ?? '',
    APPLE_PRIVATE_KEY: Deno.env.get('APPLE_PRIVATE_KEY') ?? '',
    APPLE_CLIENT_ID: Deno.env.get('APPLE_CLIENT_ID') ?? '',
    SUPABASE_URL: Deno.env.get('SUPABASE_URL') ?? '',
    SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY') ?? '',
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  };
}

function configured(env: ReturnType<typeof appleEnv>): boolean {
  return Boolean(env.APPLE_TEAM_ID && env.APPLE_KEY_ID && env.APPLE_PRIVATE_KEY && env.APPLE_CLIENT_ID);
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/-----BEGIN EC PRIVATE KEY-----/g, '')
    .replace(/-----END EC PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function appleClientSecret(env: ReturnType<typeof appleEnv>): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = encodeJson({ alg: 'ES256', kid: env.APPLE_KEY_ID });
  const payload = encodeJson({
    iss: env.APPLE_TEAM_ID,
    iat: now,
    exp: now + 60 * 50,
    aud: 'https://appleid.apple.com',
    sub: env.APPLE_CLIENT_ID,
  });
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(env.APPLE_PRIVATE_KEY.replace(/\\n/g, '\n')),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${base64Url(new Uint8Array(signature))}`;
}

async function exchangeAppleCode(
  env: ReturnType<typeof appleEnv>,
  authorizationCode: string,
): Promise<string | null> {
  const secret = await appleClientSecret(env);
  const body = new URLSearchParams({
    client_id: env.APPLE_CLIENT_ID,
    client_secret: secret,
    code: authorizationCode,
    grant_type: 'authorization_code',
  });
  const response = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as { refresh_token?: unknown };
  return typeof payload.refresh_token === 'string' ? payload.refresh_token : null;
}

async function revokeAppleToken(env: ReturnType<typeof appleEnv>, token: string): Promise<boolean> {
  const secret = await appleClientSecret(env);
  const body = new URLSearchParams({
    client_id: env.APPLE_CLIENT_ID,
    client_secret: secret,
    token,
    token_type_hint: 'refresh_token',
  });
  const response = await fetch('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  return response.ok;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'unavailable' }, 405);
  }

  const env = appleEnv();
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY || !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  const userClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const service = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  const userId = userData.user?.id;
  if (userError || !userId) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  let body: AppleBody = {};
  try {
    body = (await req.json()) as AppleBody;
  } catch {
    body = {};
  }
  const action = asString(body.action);

  if (!configured(env)) {
    return jsonResponse({ ok: true, skipped: true });
  }

  if (action === 'store') {
    const authorizationCode = asString(body.authorizationCode);
    if (!authorizationCode) {
      return jsonResponse({ ok: false, error: 'missing_code' }, 400);
    }
    const refreshToken = await exchangeAppleCode(env, authorizationCode);
    if (!refreshToken) {
      return jsonResponse({ ok: true, stored: false });
    }
    const { error } = await service.from('apple_refresh_tokens').upsert({
      user_id: userId,
      refresh_token: refreshToken,
      updated_at: new Date().toISOString(),
    });
    if (error) return jsonResponse({ ok: false, error: 'store_failed' }, 500);
    return jsonResponse({ ok: true, stored: true });
  }

  if (action === 'revoke') {
    const { data } = await service
      .from('apple_refresh_tokens')
      .select('refresh_token')
      .eq('user_id', userId)
      .maybeSingle();
    const token = typeof data?.refresh_token === 'string' ? data.refresh_token : '';
    if (token) {
      await revokeAppleToken(env, token);
    }
    await service.from('apple_refresh_tokens').delete().eq('user_id', userId);
    return jsonResponse({ ok: true, revoked: Boolean(token) });
  }

  return jsonResponse({ ok: false, error: 'unknown_action' }, 400);
});
