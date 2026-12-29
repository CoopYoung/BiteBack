/**
 * nutrition-lookup request handler. Looks up USDA FoodData Central, caches
 * by normalized item name, and never returns the API key or raw provider errors.
 */

import {
  NUTRITION_BATCH_MAX,
  USDA_TIMEOUT_MS,
  clientSafeNutritionError,
  matchFromCacheRow,
  matchFromUsdaFood,
  normalizeNutritionName,
  pickUsdaFood,
  usdaSearchUrl,
  type NutritionMatch,
  type UsdaFood,
} from './usdaNutrition';

export interface NutritionLookupDeps {
  getEnv: (name: string) => string | undefined;
  fetch: typeof fetch;
  getUser: (authHeader: string | null) => Promise<{ id: string } | null>;
  readCache: (normalizedName: string) => Promise<NutritionMatch | null>;
  writeCache: (normalizedName: string, match: NutritionMatch) => Promise<void>;
  logFailure: (userId: string | null, message: string) => Promise<void>;
}

export interface NutritionLookupItem extends NutritionMatch {
  name: string;
  quantity: number;
  caloriesTotal: number;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Headers', 'authorization, x-client-info, apikey, content-type');
  return new Response(response.body, { status: response.status, headers });
}

function asItems(body: unknown): Array<{ name: string; quantity: number }> {
  if (!body || typeof body !== 'object') return [];
  const record = body as { items?: unknown; name?: unknown; quantity?: unknown };
  if (Array.isArray(record.items)) {
    return record.items
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const row = entry as { name?: unknown; quantity?: unknown };
        const name = typeof row.name === 'string' ? row.name.trim() : '';
        const quantity =
          typeof row.quantity === 'number' && Number.isFinite(row.quantity) && row.quantity > 0
            ? Math.min(99, Math.round(row.quantity))
            : 1;
        return name ? { name, quantity } : null;
      })
      .filter((row): row is { name: string; quantity: number } => row != null)
      .slice(0, NUTRITION_BATCH_MAX);
  }
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  if (!name) return [];
  const quantity =
    typeof record.quantity === 'number' && Number.isFinite(record.quantity) && record.quantity > 0
      ? Math.min(99, Math.round(record.quantity))
      : 1;
  return [{ name, quantity }];
}

async function searchUsda(
  deps: NutritionLookupDeps,
  apiKey: string,
  query: string,
): Promise<NutritionMatch | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), USDA_TIMEOUT_MS);
  try {
    const response = await deps.fetch(usdaSearchUrl(apiKey, query), {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw Object.assign(new Error('provider_failed'), { code: 'failed' });
    }
    const payload: unknown = await response.json();
    const foods =
      payload && typeof payload === 'object' && Array.isArray((payload as { foods?: unknown }).foods)
        ? ((payload as { foods: UsdaFood[] }).foods ?? [])
        : [];
    const picked = pickUsdaFood(query, foods);
    return picked ? matchFromUsdaFood(query, picked) : null;
  } finally {
    clearTimeout(timer);
  }
}

export async function handleNutritionLookupRequest(
  req: Request,
  deps: NutritionLookupDeps,
): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return withCors(new Response('ok', { status: 200 }));
  }
  if (req.method !== 'POST') {
    return withCors(jsonResponse({ error: 'failed', message: 'Use POST.' }, 405));
  }

  let userId: string | null = null;
  try {
    const user = await deps.getUser(req.headers.get('Authorization'));
    if (!user?.id) {
      const safe = clientSafeNutritionError('unauthorized');
      return withCors(jsonResponse({ error: safe.error, message: safe.message }, safe.status));
    }
    userId = user.id;

    const apiKey = deps.getEnv('USDA_API_KEY')?.trim() ?? '';
    if (!apiKey) {
      const safe = clientSafeNutritionError('unconfigured');
      return withCors(jsonResponse({ error: safe.error, message: safe.message }, safe.status));
    }

    let body: unknown = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    const items = asItems(body);
    const results: NutritionLookupItem[] = [];

    for (const item of items) {
      const normalized = normalizeNutritionName(item.name);
      if (!normalized) continue;
      let match = await deps.readCache(normalized);
      if (!match) {
        match = await searchUsda(deps, apiKey, item.name);
        if (match) {
          try {
            await deps.writeCache(normalized, match);
          } catch {
            // A cache write miss still returns the live lookup.
          }
        }
      }
      if (!match) continue;
      results.push({
        ...match,
        name: item.name,
        quantity: item.quantity,
        caloriesTotal: match.calories * item.quantity,
      });
    }

    return withCors(jsonResponse({ items: results }, 200));
  } catch (error) {
    const safe = clientSafeNutritionError('failed');
    try {
      await deps.logFailure(userId, 'nutrition-lookup failed');
    } catch {
      // Ignore log failures.
    }
    void error;
    return withCors(jsonResponse({ error: safe.error, message: safe.message, items: [] }, safe.status));
  }
}

export { matchFromCacheRow };
