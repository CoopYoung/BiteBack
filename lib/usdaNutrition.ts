/**
 * USDA FoodData Central mapping for receipt line items.
 * Prefer Survey (FNDDS) and SR Legacy for generic and restaurant dishes.
 * Branded is a fallback. Shared by the Edge Function and unit tests.
 */

export const USDA_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
export const USDA_TIMEOUT_MS = 12_000;
export const USDA_PAGE_SIZE = 15;
export const NUTRITION_NAME_MAX = 80;
export const NUTRITION_BATCH_MAX = 20;

export type NutritionConfidence = 'high' | 'medium' | 'low';

export interface UsdaFoodNutrient {
  nutrientName?: string;
  nutrientNumber?: string;
  unitName?: string;
  value?: number;
}

export interface UsdaFood {
  fdcId?: number;
  description?: string;
  dataType?: string;
  foodNutrients?: UsdaFoodNutrient[];
}

export interface NutritionMatch {
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  description: string;
  fdcId: number | null;
  confidence: NutritionConfidence;
  dataType: string | null;
  estimated: true;
}

export function normalizeNutritionName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, NUTRITION_NAME_MAX);
}

export function dataTypeRank(dataType: string | null | undefined): number {
  const value = (dataType ?? '').toLowerCase();
  if (value.includes('survey') || value.includes('fndds')) return 0;
  if (value.includes('sr legacy') || value === 'sr legacy') return 1;
  if (value.includes('foundation')) return 2;
  if (value.includes('branded')) return 4;
  return 3;
}

function nutrientValue(
  nutrients: UsdaFoodNutrient[] | undefined,
  names: string[],
  numbers: string[],
  unit?: string,
): number | undefined {
  if (!nutrients) return undefined;
  for (const nutrient of nutrients) {
    const name = (nutrient.nutrientName ?? '').toLowerCase();
    const number = String(nutrient.nutrientNumber ?? '');
    const unitName = (nutrient.unitName ?? '').toUpperCase();
    const matchesName = names.some((candidate) => name === candidate || name.includes(candidate));
    const matchesNumber = numbers.includes(number);
    if (!matchesName && !matchesNumber) continue;
    if (unit && unitName && unitName !== unit) continue;
    if (typeof nutrient.value === 'number' && Number.isFinite(nutrient.value)) {
      return nutrient.value;
    }
  }
  return undefined;
}

export function caloriesFromFood(food: UsdaFood): number | null {
  const kcal = nutrientValue(food.foodNutrients, ['energy'], ['208'], 'KCAL');
  if (kcal != null && kcal >= 0) return Math.round(kcal);
  const anyEnergy = nutrientValue(food.foodNutrients, ['energy'], ['208']);
  if (anyEnergy != null && anyEnergy >= 0) return Math.round(anyEnergy);
  return null;
}

function nameScore(query: string, description: string): number {
  const left = normalizeNutritionName(query);
  const right = normalizeNutritionName(description);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (right.includes(left) || left.includes(right)) return 0.86;
  const leftTokens = new Set(left.split(' '));
  const rightTokens = right.split(' ');
  const overlap = rightTokens.filter((token) => leftTokens.has(token)).length;
  return overlap / Math.max(leftTokens.size, rightTokens.length, 1);
}

export function confidenceForMatch(
  query: string,
  food: UsdaFood,
): NutritionConfidence {
  const score = nameScore(query, food.description ?? '');
  const rank = dataTypeRank(food.dataType);
  if (rank <= 1 && score >= 0.86) return 'high';
  if (rank <= 2 && score >= 0.5) return 'medium';
  if (score >= 0.5) return 'medium';
  return 'low';
}

export function pickUsdaFood(query: string, foods: UsdaFood[]): UsdaFood | null {
  const usable = foods.filter((food) => caloriesFromFood(food) != null && (food.description ?? '').trim());
  if (usable.length === 0) return null;
  usable.sort((a, b) => {
    const rank = dataTypeRank(a.dataType) - dataTypeRank(b.dataType);
    if (rank !== 0) return rank;
    return nameScore(query, b.description ?? '') - nameScore(query, a.description ?? '');
  });
  return usable[0] ?? null;
}

export function matchFromUsdaFood(query: string, food: UsdaFood): NutritionMatch | null {
  const calories = caloriesFromFood(food);
  const description = (food.description ?? '').trim().slice(0, 200);
  if (calories == null || !description) return null;
  const protein = nutrientValue(food.foodNutrients, ['protein'], ['203']);
  const carbs = nutrientValue(food.foodNutrients, ['carbohydrate'], ['205']);
  const fat = nutrientValue(food.foodNutrients, ['total lipid', 'fat'], ['204']);
  return {
    calories,
    ...(protein != null ? { protein } : {}),
    ...(carbs != null ? { carbs } : {}),
    ...(fat != null ? { fat } : {}),
    description,
    fdcId: typeof food.fdcId === 'number' ? food.fdcId : null,
    confidence: confidenceForMatch(query, food),
    dataType: food.dataType?.trim() ? food.dataType.trim().slice(0, 40) : null,
    estimated: true,
  };
}

export function matchFromCacheRow(row: {
  food_description?: unknown;
  fdc_id?: unknown;
  calories_per_serving?: unknown;
  protein_g?: unknown;
  carbs_g?: unknown;
  fat_g?: unknown;
  data_type?: unknown;
  confidence?: unknown;
}): NutritionMatch | null {
  const description = typeof row.food_description === 'string' ? row.food_description.trim() : '';
  const calories = typeof row.calories_per_serving === 'number'
    ? row.calories_per_serving
    : typeof row.calories_per_serving === 'string'
      ? Number(row.calories_per_serving)
      : NaN;
  if (!description || !Number.isFinite(calories) || calories < 0) return null;
  const confidence =
    row.confidence === 'high' || row.confidence === 'medium' || row.confidence === 'low'
      ? row.confidence
      : 'low';
  const protein = typeof row.protein_g === 'number' ? row.protein_g : undefined;
  const carbs = typeof row.carbs_g === 'number' ? row.carbs_g : undefined;
  const fat = typeof row.fat_g === 'number' ? row.fat_g : undefined;
  return {
    calories: Math.round(calories),
    ...(protein != null ? { protein } : {}),
    ...(carbs != null ? { carbs } : {}),
    ...(fat != null ? { fat } : {}),
    description,
    fdcId: typeof row.fdc_id === 'number' ? row.fdc_id : null,
    confidence,
    dataType: typeof row.data_type === 'string' ? row.data_type : null,
    estimated: true,
  };
}

export function usdaSearchUrl(apiKey: string, query: string): string {
  const params = new URLSearchParams({
    api_key: apiKey,
    query,
    pageSize: String(USDA_PAGE_SIZE),
    dataType: 'Survey (FNDDS),SR Legacy,Branded',
  });
  return `${USDA_SEARCH_URL}?${params.toString()}`;
}

export function clientSafeNutritionError(code: string): { status: number; error: string; message: string } {
  if (code === 'unconfigured') {
    return {
      status: 503,
      error: 'unconfigured',
      message: 'Calorie lookup is not set up yet. You can type calories yourself.',
    };
  }
  if (code === 'unauthorized') {
    return { status: 401, error: 'unauthorized', message: 'Please sign in again.' };
  }
  return {
    status: 502,
    error: 'failed',
    message: 'Could not look up calories. You can type them yourself.',
  };
}
