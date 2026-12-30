import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { drainPushQueue } from '../../../lib/pushLogic/drainPushQueue.ts';

function bearer(header: string | null): string {
  if (!header) return '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() ?? '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method' }, 405);
  }

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const auth = bearer(req.headers.get('Authorization'));
  const cronSecret = Deno.env.get('PUSH_DRAIN_SECRET') ?? '';
  const allowed = (serviceKey && auth === serviceKey) || (cronSecret && auth === cronSecret);
  if (!allowed) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  const client = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const result = await drainPushQueue({
      client: {
        rpc: async (fn, args) => {
          const response = await client.rpc(fn, args ?? {});
          return { data: response.data, error: response.error };
        },
      },
      accessToken: Deno.env.get('EXPO_ACCESS_TOKEN'),
      sendUrl: Deno.env.get('EXPO_PUSH_URL') ?? undefined,
      receiptUrl: Deno.env.get('EXPO_PUSH_RECEIPT_URL') ?? undefined,
    });
    return jsonResponse({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'drain failed';
    return jsonResponse({ ok: false, error: message }, 500);
  }
});
