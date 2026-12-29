import { fuzzyMatch } from '@/lib/utils';
import { lookupNutritionItems } from '@/lib/api/scan';
import { demoLookupNutrition, isDemoMode } from '@/lib/demo';
import type { NutritionMatch } from '@/lib/usdaNutrition';

export interface NutritionData {
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  description?: string;
  fdcId?: number | null;
  confidence?: 'high' | 'medium' | 'low';
  estimated?: boolean;
}

/** Minimum fuzzyMatch score before a catalog hit replaces a manual calorie entry. */
const FUZZY_NUTRITION_MIN = 0.75;

// Local catalog used when USDA lookup is unavailable. Manual entry still works.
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

function catalogMatch(itemName: string): NutritionData | null {
  const normalizedName = itemName.toLowerCase().trim();
  if (!normalizedName) return null;

  const exact = MOCK_NUTRITION_DB[normalizedName];
  if (exact) return { ...exact, estimated: true, description: itemName.trim(), confidence: 'medium' };

  for (const [dbItem, data] of Object.entries(MOCK_NUTRITION_DB)) {
    if (normalizedName.includes(dbItem) || dbItem.includes(normalizedName)) {
      return { ...data, estimated: true, description: dbItem, confidence: 'medium' };
    }
  }

  if (normalizedName.length < 4) return null;

  let best: NutritionData | null = null;
  let bestScore = 0;
  for (const [dbItem, data] of Object.entries(MOCK_NUTRITION_DB)) {
    const score = fuzzyMatch(normalizedName, dbItem);
    if (score > bestScore) {
      bestScore = score;
      best = { ...data, estimated: true, description: dbItem, confidence: 'low' };
    }
  }

  if (best && bestScore >= FUZZY_NUTRITION_MIN) return best;
  return null;
}

function fromRemote(match: NutritionMatch): NutritionData {
  return {
    calories: match.calories,
    protein: match.protein,
    carbs: match.carbs,
    fat: match.fat,
    description: match.description,
    fdcId: match.fdcId,
    confidence: match.confidence,
    estimated: true,
  };
}

/**
 * Look up calories for a receipt item.
 * Demo mode uses the local sample catalog. Live mode asks USDA through
 * the nutrition-lookup Edge Function, then falls back to the local catalog.
 * A miss returns null so the diner can type calories.
 */
export async function getNutritionData(itemName: string): Promise<NutritionData | null> {
  try {
    const name = itemName.trim();
    if (!name) return null;
    if (isDemoMode()) {
      const demo = demoLookupNutrition(name);
      return demo ? fromRemote(demo) : catalogMatch(name);
    }
    const remote = await lookupNutritionItems([{ name, quantity: 1 }]);
    const match = remote.get(name);
    if (match) return fromRemote(match);
    return catalogMatch(name);
  } catch {
    return catalogMatch(itemName);
  }
}

export async function batchGetNutrition(items: string[]): Promise<Map<string, NutritionData>> {
  const results = new Map<string, NutritionData>();
  const names = items.map((item) => item.trim()).filter((item) => item.length > 0);
  if (names.length === 0) return results;

  if (!isDemoMode()) {
    try {
      const remote = await lookupNutritionItems(names.map((name) => ({ name, quantity: 1 })));
      for (const name of names) {
        const match = remote.get(name);
        if (match) results.set(name, fromRemote(match));
      }
    } catch {
      // Fall through to the local catalog for anything still missing.
    }
  }

  for (const item of names) {
    if (results.has(item)) continue;
    const nutrition = isDemoMode()
      ? (() => {
          const demo = demoLookupNutrition(item);
          return demo ? fromRemote(demo) : catalogMatch(item);
        })()
      : catalogMatch(item);
    if (nutrition) results.set(item, nutrition);
  }

  return results;
}

export function estimateCalories(itemName: string, quantity: number = 1): number {
  const nutrition = catalogMatch(itemName);
  return nutrition ? nutrition.calories * quantity : 0;
}
