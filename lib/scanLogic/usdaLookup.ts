export type NutritionConfidence = 'high' | 'medium' | 'low';

export interface UsdaMatch {
  description: string;
  fdcId: number | null;
  kcalPerServing: number;
  confidence: NutritionConfidence;
  dataType: string;
}

export type UsdaSearchFailure = 'rate_limit' | 'provider' | 'timeout';

export type UsdaSearchResult =
  | { ok: true; match: UsdaMatch | null }
  | { ok: false; reason: UsdaSearchFailure };

export interface UsdaLookupOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const USDA_SEARCH = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const PREFERRED_TYPES = ['Survey (FNDDS)', 'SR Legacy', 'Foundation'];
const FALLBACK_TYPES = ['Branded'];
export const CONDIMENT_PACKET_GRAMS = 10;
const PER_100G_TYPES = new Set(['Survey (FNDDS)', 'SR Legacy', 'Foundation']);

const MATCH_STOP_WORDS = new Set([
  'and', 'the', 'with', 'without', 'from', 'nfs', 'ns', 'as', 'to', 'of', 'in', 'on', 'or',
  'food', 'foods', 'include', 'includes', 'including',
]);

const SIZE_AND_PACK_TOKENS = new Set([
  'pc', 'pcs', 'ct', 'sm', 'md', 'lg', 'small', 'medium', 'large', 'oz', 'ea', 'each',
  'mini', 'reg', 'regular', 'pack', 'pkt', 'pk',
]);

const ABBREVIATIONS: Record<string, string> = {
  chz: 'cheese',
  bcn: 'bacon',
  chkn: 'chicken',
  chk: 'chicken',
  sm: 'small',
  md: 'medium',
  med: 'medium',
  lg: 'large',
  coke: 'cola',
  pepsi: 'cola',
  sprite: 'lemon lime soda',
  picante: 'salsa',
};

const CONDIMENT_WORDS = ['picante', 'ketchup', 'catsup', 'salsa', 'sauce', 'mustard', 'mayo', 'packet', 'ranch', 'dressing'];
const CANDY_OR_GIFT_WORDS = ['truffle', 'truffles', 'candy', 'gift', 'chocolate box', 'artisan'];
const SODA_WORDS = ['cola', 'coke', 'pepsi', 'sprite', 'soda', 'soft drink'];
const GENERIC_MEAL_WORDS = new Set(['combo', 'combos', 'meal', 'special', 'platter', 'dinner', 'lunch', 'value']);
const SAUCE_FOOD_WORDS = ['sauce', 'salsa', 'dressing', 'dip', 'dipping', 'ranch', 'ketchup', 'mustard', 'mayo', 'condiment'];
const WRAP_OR_ENTREE_WORDS = ['wrap', 'sandwich', 'burger', 'taco', 'burrito', 'pretzel', 'snack', 'chicken'];

const MODIFIER_WORDS =
  '(?:easy|no|light|extra|add|added|without|hold|only|sub|substitute|side|plain|well|dry|wet)';

/**
 * Receipt modifiers are appended to the item they belong to ("SM COKE, EASY ICE").
 * They describe preparation, not the food, so drop them before matching.
 */
export function stripItemModifiers(name: string): string {
  let value = name;
  const trailing = new RegExp('\\s*[,;(]\\s*' + MODIFIER_WORDS + '\\b.*$', 'i');
  value = value.replace(trailing, '');
  value = value.replace(/\s*\([^)]*\)\s*$/, '');
  return value.trim() || name.trim();
}

export function normalizeItemName(name: string): string {
  return stripItemModifiers(name).toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

function expandAbbreviations(value: string): string {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((token) => ABBREVIATIONS[token] ?? token)
    .join(' ');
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

function matchTokens(value: string): string[] {
  return expandAbbreviations(value)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !MATCH_STOP_WORDS.has(token) && !/^\d+$/.test(token))
    .map((token) => (token.length > 3 && token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token));
}

function meaningfulTokens(value: string): string[] {
  return matchTokens(value).filter((token) => !SIZE_AND_PACK_TOKENS.has(token));
}

function tokensOverlap(left: string, right: string): boolean {
  return left === right || (left.length >= 4 && right.includes(left)) || (right.length >= 4 && left.includes(right));
}

function overlapCount(queryTokens: string[], descriptionTokens: string[]): number {
  return queryTokens.filter((token) => descriptionTokens.some((other) => tokensOverlap(token, other))).length;
}

function containsAny(value: string, words: string[]): boolean {
  const lower = value.toLowerCase();
  return words.some((word) => lower.includes(word));
}

export function isCondimentPacket(query: string): boolean {
  const lower = query.toLowerCase();
  if (/\b(pc|pcs|packet|pkt)\b/.test(lower)) return true;
  return containsAny(lower, ['picante', 'ketchup', 'catsup', 'salsa']);
}

export function isSodaQuery(query: string): boolean {
  return containsAny(expandAbbreviations(query), SODA_WORDS);
}

function isSauceQuery(query: string): boolean {
  return containsAny(query, CONDIMENT_WORDS) || isCondimentPacket(query);
}

function isGenericMealQuery(query: string): boolean {
  const tokens = meaningfulTokens(query);
  return tokens.length > 0 && tokens.every((token) => GENERIC_MEAL_WORDS.has(token));
}

function categoryMismatch(query: string, description: string): boolean {
  if (isCondimentPacket(query) && containsAny(description, CANDY_OR_GIFT_WORDS)) return true;
  if (/\bice\b/.test(query.toLowerCase()) && !/\b(cream|tea|coffee)\b/.test(query.toLowerCase())) {
    if (!/\bice\b/.test(description.toLowerCase())) return true;
  }
  if (isSodaQuery(query) && containsAny(description, ['cottage', 'cheese', 'truffle', 'candy'])) return true;
  if (isSauceQuery(query) && containsAny(description, WRAP_OR_ENTREE_WORDS) && !containsAny(description, SAUCE_FOOD_WORDS)) {
    return true;
  }
  if (isGenericMealQuery(query) && containsAny(description, ['combos', 'pretzel', 'snack', 'cracker'])) return true;
  if (/\boyster\b/.test(query.toLowerCase()) && /\b(egg|vegetable|pork|bao|noodle)\b/.test(query.toLowerCase())) {
    if (/\bsalsify\b|\bvegetable oyster\b/.test(description.toLowerCase())) return true;
  }
  return false;
}

/**
 * USDA search ranks loosely, so an unknown item name can return an unrelated
 * food. Keep a food only when it shares meaningful food words with the item.
 */
export function isRelevantFood(query: string, description: string): boolean {
  if (categoryMismatch(query, description)) return false;
  if (isGenericMealQuery(query)) return false;
  const queryTokens = meaningfulTokens(query);
  if (queryTokens.length === 0) return false;
  const descriptionTokens = meaningfulTokens(description);
  const overlap = overlapCount(queryTokens, descriptionTokens);
  if (queryTokens.length === 1) return overlap >= 1;
  if (overlap >= 2) return true;
  const head = queryTokens[queryTokens.length - 1];
  return overlap >= 1 && descriptionTokens.some((token) => tokensOverlap(head ?? '', token));
}

export function isPlausibleNutritionMatch(query: string, description: string, confidence: NutritionConfidence): boolean {
  if (!isRelevantFood(query, description)) return false;
  if (confidence === 'low') return false;
  if (isGenericMealQuery(query)) return false;
  if (isSauceQuery(query) && !containsAny(description, SAUCE_FOOD_WORDS) && !isCondimentPacket(query)) return false;
  return true;
}

function scoreMatch(query: string, description: string, dataType: string): NutritionConfidence {
  const left = expandAbbreviations(query);
  const right = description.toLowerCase();
  if (right === left || right.startsWith(`${left},`) || right.startsWith(`${left} `)) {
    return PREFERRED_TYPES.includes(dataType) ? 'high' : 'medium';
  }
  const queryTokens = meaningfulTokens(query);
  const overlap = overlapCount(queryTokens, meaningfulTokens(description));
  if (overlap >= Math.min(2, queryTokens.length) && PREFERRED_TYPES.includes(dataType)) return 'medium';
  if (right.includes(left) || left.includes(right)) {
    return PREFERRED_TYPES.includes(dataType) ? 'medium' : 'low';
  }
  return overlap >= 1 ? 'low' : 'low';
}

function gramsFromUnit(size: number, unit: string): number | null {
  const normalized = unit.trim().toLowerCase();
  if (!Number.isFinite(size) || size <= 0) return null;
  if (normalized === 'g' || normalized === 'grm' || normalized === 'gram' || normalized === 'grams') return size;
  if (normalized === 'ml' || normalized === 'mlt') return size;
  if (normalized === 'oz' || normalized === 'onz') return size * 28.35;
  if (normalized === 'fl oz' || normalized === 'oza') return size * 29.57;
  return null;
}

function portionGramsFromFood(food: Record<string, unknown>): number | null {
  const servingSize = typeof food.servingSize === 'number' ? food.servingSize : Number(food.servingSize);
  const servingUnit = typeof food.servingSizeUnit === 'string' ? food.servingSizeUnit : '';
  const fromServing = gramsFromUnit(servingSize, servingUnit);
  if (fromServing != null) return fromServing;

  const portions = Array.isArray(food.foodPortions) ? food.foodPortions : [];
  for (const entry of portions) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const grams = typeof row.gramWeight === 'number' ? row.gramWeight : Number(row.gramWeight);
    if (Number.isFinite(grams) && grams > 0) return grams;
  }
  return null;
}

export function typicalPortionGrams(query: string): number {
  const lower = expandAbbreviations(query);
  // A fast-food sauce packet holds roughly 9-12 g, far less than a 2 Tbsp serving.
  if (isCondimentPacket(query)) return CONDIMENT_PACKET_GRAMS;
  if (isSodaQuery(query)) {
    if (/\b(small|sm)\b/.test(query.toLowerCase()) || /\bsm\b/.test(lower)) return 355;
    if (/\b(large|lg)\b/.test(query.toLowerCase())) return 591;
    return 473;
  }
  if (/\btaquito/.test(lower)) return 85;
  if (/\btaco/.test(lower)) return 100;
  if (/\bburger|hamburger/.test(lower)) return 150;
  if (/\bfries|fry/.test(lower)) return 115;
  if (/\bpizza/.test(lower)) return 120;
  if (/\bsandwich/.test(lower)) return 160;
  if (/\bsalad/.test(lower)) return 200;
  if (/\bice cream/.test(lower)) return 70;
  return 120;
}

export function kcalForTypicalServing(
  kcalValue: number,
  dataType: string,
  query: string,
  food: Record<string, unknown>,
): number {
  if (!PER_100G_TYPES.has(dataType)) {
    if (isCondimentPacket(query)) {
      const servingGrams = portionGramsFromFood(food);
      if (servingGrams != null && servingGrams > CONDIMENT_PACKET_GRAMS) {
        return Math.max(0, Math.round((kcalValue * CONDIMENT_PACKET_GRAMS) / servingGrams));
      }
    }
    return Math.round(kcalValue);
  }
  const grams = portionGramsFromFood(food) ?? typicalPortionGrams(query);
  return Math.max(0, Math.round((kcalValue * grams) / 100));
}

function pickFood(query: string, foods: unknown[], types: string[]): UsdaMatch | null {
  let best: UsdaMatch | null = null;
  let bestScore = -1;
  for (const entry of foods) {
    if (!entry || typeof entry !== 'object') continue;
    const food = entry as Record<string, unknown>;
    const dataType = typeof food.dataType === 'string' ? food.dataType : '';
    if (!types.includes(dataType)) continue;
    const rawKcal = nutrientKcal(food);
    if (rawKcal == null) continue;
    if (typeof food.description === 'string' && !isRelevantFood(query, food.description)) continue;
    const description = typeof food.description === 'string' ? food.description : query;
    const fdcId = typeof food.fdcId === 'number' ? food.fdcId : Number(food.fdcId);
    const kcal = kcalForTypicalServing(rawKcal, dataType, query, food);
    let confidence = scoreMatch(query, description, dataType);
    if (!isPlausibleNutritionMatch(query, description, confidence)) confidence = 'low';
    const rank = (confidence === 'high' ? 3 : confidence === 'medium' ? 2 : 1) + overlapCount(meaningfulTokens(query), meaningfulTokens(description));
    if (rank > bestScore) {
      bestScore = rank;
      best = {
        description,
        fdcId: Number.isFinite(fdcId) ? fdcId : null,
        kcalPerServing: kcal,
        confidence,
        dataType,
      };
    }
  }
  return best;
}

export function searchQueryForItem(query: string): string {
  const expanded = expandAbbreviations(normalizeItemName(query));
  if (isGenericMealQuery(query)) return '';
  if (isCondimentPacket(query) || isSauceQuery(query)) {
    if (expanded.includes('picante') || expanded.includes('salsa')) return 'salsa';
    if (expanded.includes('ketchup') || expanded.includes('catsup')) return 'ketchup';
    if (expanded.includes('ranch')) return 'ranch dressing';
    return 'sauce';
  }
  if (isSodaQuery(query)) return 'cola soft drink';
  return expanded;
}

export async function searchUsdaFoodDetailed(
  query: string,
  apiKey: string,
  options: UsdaLookupOptions = {},
): Promise<UsdaSearchResult> {
  const normalized = normalizeItemName(query);
  if (!normalized || !apiKey.trim()) return { ok: true, match: null };
  if (!searchQueryForItem(normalized)) return { ok: true, match: null };

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const search = searchQueryForItem(normalized);
    // Branded products crowd out generic per-100 g entries for sauces, so read a
    // larger page for condiment packets. Repeating dataType makes USDA's gateway
    // return intermittent 400s, so filter by data type locally instead.
    const pageSize = isCondimentPacket(normalized) ? 50 : 15;
    const url = `${USDA_SEARCH}?query=${encodeURIComponent(search)}&pageSize=${pageSize}&api_key=${encodeURIComponent(apiKey)}`;
    const response = await fetchImpl(url, { signal: controller.signal });
    if (response.status === 429) return { ok: false, reason: 'rate_limit' };
    if (!response.ok) return { ok: false, reason: 'provider' };
    const body = (await response.json()) as { foods?: unknown[] };
    const foods = Array.isArray(body.foods) ? body.foods : [];
    const match = pickFood(normalized, foods, PREFERRED_TYPES) ?? pickFood(normalized, foods, FALLBACK_TYPES);
    return { ok: true, match };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return { ok: false, reason: 'timeout' };
    return { ok: false, reason: 'provider' };
  } finally {
    clearTimeout(timer);
  }
}

export async function searchUsdaFood(
  query: string,
  apiKey: string,
  options: UsdaLookupOptions = {},
): Promise<UsdaMatch | null> {
  const result = await searchUsdaFoodDetailed(query, apiKey, options);
  return result.ok ? result.match : null;
}

export function caloriesForQuantity(kcalPerServing: number, quantity: number): number {
  const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  return Math.round(kcalPerServing * qty);
}

export function matchedConfidenceScore(confidence: string | null | undefined): number | null {
  if (confidence === 'high') return 0.9;
  if (confidence === 'medium') return 0.8;
  if (confidence === 'low') return 0.4;
  if (confidence) return 0.7;
  return null;
}
