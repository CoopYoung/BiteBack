import { fuzzyMatch } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { demoNutritionData, isDemoMode } from '@/lib/demo';
import { matchedConfidenceScore } from '@/lib/scanLogic/usdaLookup';

export interface NutritionData {
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  description?: string;
  fdcId?: number | null;
  confidence?: string | null;
  estimated?: boolean;
  matchedConfidence?: number | null;
}

/** Minimum fuzzyMatch score before a catalog hit replaces a manual calorie entry. */
const FUZZY_NUTRITION_MIN = 0.75;

// Local catalog used when USDA has no match, the lookup fails, or tests run offline.
const MOCK_NUTRITION_DB: Record<string, NutritionData> = {
  'big mac': { calories: 550, protein: 25, carbs: 45, fat: 28 },
  'mcchicken': { calories: 400, protein: 17, carbs: 39, fat: 20 },
  'fries': { calories: 320, protein: 4, carbs: 36, fat: 17 },
  'coke': { calories: 140, protein: 0, carbs: 39, fat: 0 },
  'chicken burrito': { calories: 450, protein: 35, carbs: 40, fat: 15 },
  'rice bowl': { calories: 520, protein: 18, carbs: 65, fat: 12 },
  'salad': { calories: 250, protein: 15, carbs: 20, fat: 10 },
  'pizza': { calories: 300, protein: 12, carbs: 36, fat: 12 },
  'taco': { calories: 170, protein: 9, carbs: 14, fat: 8 },
  'sandwich': { calories: 380, protein: 20, carbs: 42, fat: 15 },
  'pasta': { calories: 450, protein: 15, carbs: 60, fat: 10 },
  'burger': { calories: 500, protein: 28, carbs: 42, fat: 22 },
  'chicken wings': { calories: 320, protein: 30, carbs: 5, fat: 18 },
  'sushi': { calories: 280, protein: 12, carbs: 35, fat: 8 },
  'coffee': { calories: 5, protein: 0, carbs: 1, fat: 0 },
};

/**
 * Match a receipt item to the local nutrition catalog.
 * Exact, then substring, then fuzzy. Empty names never match.
 * Live USDA lookup goes through the nutrition-lookup Edge Function first.
 */
function findNutritionEntry(itemName: string): NutritionData | null {
  const normalizedName = itemName.toLowerCase().trim();
  if (!normalizedName) return null;

  const exact = MOCK_NUTRITION_DB[normalizedName];
  if (exact) return exact;

  for (const [dbItem, data] of Object.entries(MOCK_NUTRITION_DB)) {
    if (normalizedName.includes(dbItem) || dbItem.includes(normalizedName)) {
      return data;
    }
  }

  if (normalizedName.length < 4) return null;

  let best: NutritionData | null = null;
  let bestScore = 0;
  for (const [dbItem, data] of Object.entries(MOCK_NUTRITION_DB)) {
    const score = fuzzyMatch(normalizedName, dbItem);
    if (score > bestScore) {
      bestScore = score;
      best = data;
    }
  }

  if (best && bestScore >= FUZZY_NUTRITION_MIN) return best;
  return null;
}

function asNutritionRow(row: Record<string, unknown> | undefined): NutritionData | null {
  if (!row || row.found !== true) return null;
  const calories = Number(row.kcalPerServing ?? row.calories);
  if (!Number.isFinite(calories) || calories < 0) return null;
  const confidence = typeof row.confidence === 'string' ? row.confidence : null;
  return {
    calories,
    description: typeof row.description === 'string' ? row.description : undefined,
    fdcId: typeof row.fdcId === 'number' ? row.fdcId : null,
    confidence,
    estimated: true,
    matchedConfidence: matchedConfidenceScore(confidence),
  };
}

async function lookupRemoteNutritionBatch(itemNames: string[]): Promise<Array<NutritionData | null>> {
  const { data, error } = await supabase.functions.invoke('nutrition-lookup', {
    body: { items: itemNames.map((name) => ({ name, quantity: 1 })) },
  });
  if (error) return itemNames.map(() => null);
  const payload = data as { items?: Array<Record<string, unknown>> } | null;
  const rows = Array.isArray(payload?.items) ? payload.items : [];
  return itemNames.map((_, index) => asNutritionRow(rows[index]));
}

export async function getNutritionData(itemName: string): Promise<NutritionData | null> {
  try {
    if (isDemoMode()) return demoNutritionData(itemName) ?? findNutritionEntry(itemName);
    try {
      const remote = (await lookupRemoteNutritionBatch([itemName]))[0] ?? null;
      if (remote) return remote;
    } catch {
      // USDA lookup is optional. The local catalog and manual entry still work.
    }
    return findNutritionEntry(itemName);
  } catch {
    return findNutritionEntry(itemName);
  }
}

export async function batchGetNutrition(items: string[]): Promise<Map<string, NutritionData>> {
  const results = new Map<string, NutritionData>();
  if (items.length === 0) return results;

  if (isDemoMode()) {
    for (const item of items) {
      const nutrition = demoNutritionData(item) ?? findNutritionEntry(item);
      if (nutrition) results.set(item, nutrition);
    }
    return results;
  }

  try {
    const remote = await lookupRemoteNutritionBatch(items);
    items.forEach((item, index) => {
      const nutrition = remote[index] ?? findNutritionEntry(item);
      if (nutrition) results.set(item, nutrition);
    });
    return results;
  } catch {
    for (const item of items) {
      const nutrition = findNutritionEntry(item);
      if (nutrition) results.set(item, nutrition);
    }
    return results;
  }
}

export function estimateCalories(itemName: string, quantity: number = 1): number {
  const nutrition = findNutritionEntry(itemName);
  return nutrition ? nutrition.calories * quantity : 0;
}
