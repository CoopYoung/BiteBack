export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function envMap(): Record<string, string | undefined> {
  return {
    VISION_API_KEY: Deno.env.get('VISION_API_KEY'),
    VISION_API_BASE_URL: Deno.env.get('VISION_API_BASE_URL'),
    VISION_MODEL: Deno.env.get('VISION_MODEL'),
    VISION_FALLBACK_BASE_URL: Deno.env.get('VISION_FALLBACK_BASE_URL'),
    VISION_FALLBACK_MODEL: Deno.env.get('VISION_FALLBACK_MODEL'),
    VISION_FALLBACK_API_KEY: Deno.env.get('VISION_FALLBACK_API_KEY'),
    VISION_FREE_DAILY_CAP: Deno.env.get('VISION_FREE_DAILY_CAP'),
    VISION_PREMIUM_DAILY_CAP: Deno.env.get('VISION_PREMIUM_DAILY_CAP'),
    VISION_DAILY_GLOBAL_CAP: Deno.env.get('VISION_DAILY_GLOBAL_CAP'),
    VISION_TIMEOUT_MS: Deno.env.get('VISION_TIMEOUT_MS'),
    VISION_FALLBACK_TIMEOUT_MS: Deno.env.get('VISION_FALLBACK_TIMEOUT_MS'),
    VISION_TOTAL_BUDGET_MS: Deno.env.get('VISION_TOTAL_BUDGET_MS'),
    USDA_API_KEY: Deno.env.get('USDA_API_KEY'),
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_ANON_KEY: Deno.env.get('SUPABASE_ANON_KEY'),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  };
}
