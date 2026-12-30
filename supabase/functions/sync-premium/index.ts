import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { syncPremiumFromRevenueCat, type SyncPremiumStore } from '../../../lib/premiumLogic/syncPremium.ts';

function userClient(authHeader: string) {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  return createClient(url, anon, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function premiumStore(): SyncPremiumStore {
  const client = serviceClient();
  return {
    async readLastEventAt(userId) {
      const { data, error } = await client
        .from('user_subscriptions')
        .select('last_event_at')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      return typeof data?.last_event_at === 'string' ? data.last_event_at : null;
    },
    async applyEntitlement(input) {
      const { data, error } = await client.rpc('apply_premium_entitlement', {
        p_user_id: input.userId,
        p_is_premium: input.isPremium,
        p_entitlement: input.entitlement,
        p_expires_at: input.expiresAt,
        p_store: input.store,
        p_environment: input.environment,
        p_event_id: input.eventId,
        p_event_type: input.eventType,
        p_event_at: input.eventAt,
      });
      if (error) throw error;
      return data === true;
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'unavailable' }, 405);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  const users = userClient(authHeader);
  const { data: authData, error: authError } = await users.auth.getUser();
  if (authError || !authData.user?.id) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401);
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await req.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    body = {};
  }

  try {
    const result = await syncPremiumFromRevenueCat({
      userId: authData.user.id,
      secretApiKey: Deno.env.get('REVENUECAT_SECRET_API_KEY'),
      store: premiumStore(),
      entitlementId: Deno.env.get('REVENUECAT_ENTITLEMENT_ID') ?? undefined,
      baseUrl: Deno.env.get('REVENUECAT_API_BASE_URL') ?? undefined,
      clientPremiumFlag: body.is_premium ?? body.isPremium,
    });
    return jsonResponse(result.body, result.status);
  } catch {
    return jsonResponse({ ok: false, error: 'unavailable' }, 500);
  }
});
