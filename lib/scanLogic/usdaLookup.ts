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

function pickFood(query: string, foods: unknown[], types: string[]): UsdaMatch | null {
  for (const entry of foods) {
    if (!entry || typeof entry !== 'object') continue;
    const food = entry as Record<string, unknown>;
    const dataType = typeof food.dataType === 'string' ? food.dataType : '';
    if (!types.includes(dataType)) continue;
    const kcal = nutrientKcal(food);
    if (kcal == null) continue;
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
