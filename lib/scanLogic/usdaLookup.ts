export type NutritionConfidence = 'high' | 'medium' | 'low';

export interface UsdaMatch {
  description: string;
  fdcId: number | null;
  kcalPerServing: number;
  confidence: NutritionConfidence;
  dataType: string;
}

export interface UsdaLookupOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const USDA_SEARCH = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const PREFERRED_TYPES = ['Survey (FNDDS)', 'SR Legacy'];
const FALLBACK_TYPES = ['Branded'];

export function normalizeItemName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

function nutrientKcal(food: Record<string, unknown>): number | null {
  const nutrients = Array.isArray(food.foodNutrients) ? food.foodNutrients : [];
  for (const entry of nutrients) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const id = row.nutrientId ?? row.nutrientNumber;
    const name = typeof row.nutrientName === 'string' ? row.nutrientName.toLowerCase() : '';
    const unit = typeof row.unitName === 'string' ? row.unitName.toLowerCase() : '';
    const value = typeof row.value === 'number' ? row.value : Number(row.value);
    const isEnergy =
      id === 1008 ||
      id === '1008' ||
      id === 208 ||
      id === '208' ||
      name === 'energy' ||
      name.includes('energy');
    if (!isEnergy || !Number.isFinite(value) || value < 0) continue;
    if (unit === 'kj') return Math.round(value / 4.184);
    return Math.round(value);
  }
  return null;
}

function scoreMatch(query: string, description: string, dataType: string): NutritionConfidence {
  const left = query.toLowerCase();
  const right = description.toLowerCase();
  if (right === left || right.startsWith(`${left},`) || right.startsWith(`${left} `)) {
    return PREFERRED_TYPES.includes(dataType) ? 'high' : 'medium';
  }
  if (right.includes(left) || left.includes(right)) {
    return PREFERRED_TYPES.includes(dataType) ? 'medium' : 'low';
  }
  return 'low';
}

const MATCH_STOP_WORDS = new Set([
  'and', 'the', 'with', 'without', 'from', 'nfs', 'ns', 'as', 'to', 'of', 'in', 'on', 'or',
  'food', 'foods', 'include', 'includes', 'including',
]);

function matchTokens(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !MATCH_STOP_WORDS.has(token))
    .map((token) => (token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token));
}

/**
 * USDA search ranks loosely, so an unknown item name can return an unrelated
 * food ("zzqx nonexistent" -> oats). Keep a food only when it shares a word
 * with the item name, so a bad match never fills in wrong calories.
 */
export function isRelevantFood(query: string, description: string): boolean {
  const queryTokens = matchTokens(query);
  if (queryTokens.length === 0) return false;
  const descriptionTokens = matchTokens(description);
  return queryTokens.some((token) =>
    descriptionTokens.some(
      (other) => other === token || (token.length >= 4 && other.includes(token)) || (other.length >= 4 && token.includes(other)),
    ),
  );
}

function pickFood(query: string, foods: unknown[], types: string[]): UsdaMatch | null {
  for (const entry of foods) {
    if (!entry || typeof entry !== 'object') continue;
    const food = entry as Record<string, unknown>;
    const dataType = typeof food.dataType === 'string' ? food.dataType : '';
    if (!types.includes(dataType)) continue;
    const kcal = nutrientKcal(food);
    if (kcal == null) continue;
    if (typeof food.description === 'string' && !isRelevantFood(query, food.description)) continue;
    const description = typeof food.description === 'string' ? food.description : query;
    const fdcId = typeof food.fdcId === 'number' ? food.fdcId : Number(food.fdcId);
    return {
      description,
      fdcId: Number.isFinite(fdcId) ? fdcId : null,
      kcalPerServing: kcal,
      confidence: scoreMatch(query, description, dataType),
      dataType,
    };
  }
  return null;
}

export async function searchUsdaFood(
  query: string,
  apiKey: string,
  options: UsdaLookupOptions = {},
): Promise<UsdaMatch | null> {
  const normalized = normalizeItemName(query);
  if (!normalized || !apiKey.trim()) return null;

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${USDA_SEARCH}?query=${encodeURIComponent(normalized)}&pageSize=15&api_key=${encodeURIComponent(apiKey)}`;
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) return null;
    const body = (await response.json()) as { foods?: unknown[] };
    const foods = Array.isArray(body.foods) ? body.foods : [];
    return pickFood(normalized, foods, PREFERRED_TYPES) ?? pickFood(normalized, foods, FALLBACK_TYPES);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function caloriesForQuantity(kcalPerServing: number, quantity: number): number {
  const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  return Math.round(kcalPerServing * qty);
}
