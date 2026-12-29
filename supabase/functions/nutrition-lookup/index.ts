import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.58.0';
import { corsHeaders, envMap, jsonResponse } from '../_shared/cors.ts';
import {
  caloriesForQuantity,
  normalizeItemName,
  searchUsdaFoodDetailed,
  type NutritionConfidence,
} from '../../../lib/scanLogic/usdaLookup.ts';

interface LookupItem {
  name?: unknown;
  quantity?: unknown;
}

interface CacheRow {
  normalized_name: string;
  food_description: string | null;
  fdc_id: number | null;
  kcal_per_serving: number | null;
  confidence: NutritionConfidence | null;
  data_type: string | null;
  found: boolean | null;
  cached_until: string | null;
}

function asName(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asQuantity(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 1;
  return parsed;
}

function cacheFresh(row: CacheRow | null): boolean {
  if (!row) return false;
  if (!row.cached_until) return row.found !== false;
  return Date.parse(row.cached_until) > Date.now();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'unavailable' }, 405);
  }

  const env = envMap();
  const supabaseUrl = env.SUPABASE_URL ?? '';
  const anonKey = env.SUPABASE_ANON_KEY ?? '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!supabaseUrl || !anonKey || !serviceKey || !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, error: 'unauthorized', items: [] }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const service = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user?.id) {
    return jsonResponse({ ok: false, error: 'unauthorized', items: [] }, 401);
  }

  let items: LookupItem[] = [];
  try {
    const body = (await req.json()) as { items?: unknown; name?: unknown; quantity?: unknown };
    if (Array.isArray(body.items)) items = body.items as LookupItem[];
    else if (body.name) items = [{ name: body.name, quantity: body.quantity }];
  } catch {
    items = [];
  }

  const apiKey = env.USDA_API_KEY?.trim() ?? '';
  const results = [];

  for (const item of items.slice(0, 40)) {
    const name = asName(item.name);
    const quantity = asQuantity(item.quantity);
    const normalized = normalizeItemName(name);
    if (!normalized) {
      results.push({
        name,
        quantity,
        found: false,
        calories: null,
        kcalPerServing: null,
        description: null,
        fdcId: null,
        confidence: null,
        error: null,
      });
      continue;
    }

    const cached = await service
      .from('nutrition_lookup_cache')
      .select('normalized_name, food_description, fdc_id, kcal_per_serving, confidence, data_type, found, cached_until')
      .eq('normalized_name', normalized)
      .maybeSingle();
    let match = cached.data as CacheRow | null;
    if (match && !cacheFresh(match)) match = null;

    if (match?.found === false) {
      results.push({
        name,
        quantity,
        found: false,
        calories: null,
        kcalPerServing: null,
        description: null,
        fdcId: null,
        confidence: null,
        error: null,
      });
      continue;
    }

    if (!match && apiKey) {
      const usda = await searchUsdaFoodDetailed(normalized, apiKey);
      if (!usda.ok) {
        results.push({
          name,
          quantity,
          found: false,
          calories: null,
          kcalPerServing: null,
          description: null,
          fdcId: null,
          confidence: null,
          error: usda.reason,
        });
        continue;
      }
      if (usda.match) {
        const row = {
          normalized_name: normalized,
          food_description: usda.match.description.slice(0, 200),
          fdc_id: usda.match.fdcId,
          kcal_per_serving: usda.match.kcalPerServing,
          confidence: usda.match.confidence,
          data_type: usda.match.dataType,
          found: true,
          cached_until: null,
        };
        await service.from('nutrition_lookup_cache').upsert(row);
        match = row;
      } else {
        const missUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
        await service.from('nutrition_lookup_cache').upsert({
          normalized_name: normalized,
          food_description: '',
          fdc_id: null,
          kcal_per_serving: 0,
          confidence: 'low',
          data_type: null,
          found: false,
          cached_until: missUntil,
        });
      }
    }

    if (!match || match.found === false || match.kcal_per_serving == null) {
      results.push({
        name,
        quantity,
        found: false,
        calories: null,
        kcalPerServing: null,
        description: null,
        fdcId: null,
        confidence: null,
        error: apiKey ? null : 'unavailable',
      });
      continue;
    }

    results.push({
      name,
      quantity,
      found: true,
      calories: caloriesForQuantity(Number(match.kcal_per_serving), quantity),
      kcalPerServing: Number(match.kcal_per_serving),
      description: match.food_description,
      fdcId: match.fdc_id,
      confidence: match.confidence,
      estimated: true,
      error: null,
    });
  }

  return jsonResponse({ ok: true, items: results });
});
