import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { handleRevenueCatWebhook, type PremiumStore } from '../../../lib/premiumLogic/webhookHandler.ts';

function serviceClient() {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function premiumStore(): PremiumStore {
  const client = serviceClient();
  return {
    async recordEvent(input) {
      const { data, error } = await client.rpc('record_revenuecat_event', {
        p_event_id: input.eventId,
        p_event_type: input.eventType,
        p_app_user_id: input.appUserId,
        p_environment: input.environment,
      });
      if (error) throw error;
      return data === true;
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
        p_expires_from_user: input.expiresFromUserId ?? null,
      });
      if (error) throw error;
      return data === true;
    },
    async finishEvent(eventId) {
      const { error } = await client.rpc('finish_revenuecat_event', { p_event_id: eventId });
      if (error) throw error;
    },
    async releaseEvent(eventId) {
      const { error } = await client.rpc('release_revenuecat_event', { p_event_id: eventId });
      if (error) throw error;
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

  let payload: unknown = null;
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid' }, 400);
  }

  try {
    const result = await handleRevenueCatWebhook({
      authorization: req.headers.get('Authorization'),
      secret: Deno.env.get('REVENUECAT_WEBHOOK_AUTH'),
      payload,
      store: premiumStore(),
      entitlementId: Deno.env.get('REVENUECAT_ENTITLEMENT_ID') ?? undefined,
    });
    return jsonResponse(result.body, result.status);
  } catch {
    return jsonResponse({ ok: false, error: 'unavailable' }, 500);
  }
});
