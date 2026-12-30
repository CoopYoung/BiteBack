import {
  bitterBand,
  bitterBandLabel,
  formatBitterScore,
  type BitterBand,
  type BitterConfidence,
} from '@/lib/bitterScale';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { CITY_MAX, RESTAURANT_NAME_MAX } from '@/lib/textLimits';

export const COMPARE_RESTAURANT_LIMIT = 3;
export const COMPARE_SHARED_DISH_LIMIT = 8;

export type CompareMode = 'meals' | 'restaurants';
export type ComparePickSource = 'saved' | 'history' | 'search';

export interface CompareRestaurantRef {
  restaurantName: string;
  city: string;
}

export interface ComparedRestaurant {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  score: number | null;
  band: BitterBand | null;
  bandLabel: string | null;
  confidence: BitterConfidence | null;
  sampleCount: number;
  tasteScore: number | null;
  qualityScore: number | null;
  valueScore: number | null;
  typicalPrice: number | null;
  caloriesPerDollar: number | null;
  pricedSampleCount: number;
  scoreDelta: number | null;
  sparkline: Array<number | null>;
}

export interface ComparedDishSpot {
  restaurantKey: string;
  cityKey: string;
  typicalPrice: number | null;
  typicalCalories: number | null;
  caloriesPerDollar: number | null;
  score: number | null;
  band: BitterBand | null;
  bandLabel: string | null;
  confidence: BitterConfidence | null;
  sampleCount: number;
}

export interface ComparedSharedDish {
  itemKey: string;
  itemName: string;
  spots: ComparedDishSpot[];
}

export interface RestaurantCompareResult {
  restaurants: ComparedRestaurant[];
  sharedDishes: ComparedSharedDish[];
}

export type RecommendationKind = 'winner' | 'tie' | 'insufficient';

export interface RestaurantRecommendation {
  kind: RecommendationKind;
  winnerKeys: string[];
  headline: string;
  detail: string;
}

interface ComparePayload {
  restaurants?: unknown;
  shared_dishes?: unknown;
}

function asFinite(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asBand(value: unknown, score: number | null): BitterBand | null {
  if (value === 'sweet' || value === 'solid' || value === 'meh' || value === 'bitter') {
    return value;
  }
  return score == null ? null : bitterBand(score);
}

function asConfidence(value: unknown): BitterConfidence | null {
  if (value === 'high' || value === 'med' || value === 'low') return value;
  return null;
}

function asSparkline(value: unknown): Array<number | null> {
  if (!Array.isArray(value)) return [];
  return value.map((point) => asFinite(point));
}

export function compareRestaurantId(restaurant: string, city: string): string {
  return `${restaurantKey(restaurant)}|${cityKey(city)}`;
}

export function restaurantDisplayName(name: string, city: string): string {
  const trimmedName = name.trim() || 'Restaurant';
  const trimmedCity = city.trim();
  return trimmedCity ? `${trimmedName} in ${trimmedCity}` : trimmedName;
}

export function parseCompareMode(value: string | string[] | undefined): CompareMode {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === 'restaurants' ? 'restaurants' : 'meals';
}

function routeParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() ?? '';
}

/** Read up to three restaurant slots from URL params. Invalid slots are skipped. */
export function parseCompareRestaurantParams(params: {
  r1?: string | string[];
  c1?: string | string[];
  r2?: string | string[];
  c2?: string | string[];
  r3?: string | string[];
  c3?: string | string[];
}): CompareRestaurantRef[] {
  const slots: Array<[string | string[] | undefined, string | string[] | undefined]> = [
    [params.r1, params.c1],
    [params.r2, params.c2],
    [params.r3, params.c3],
  ];
  const seen = new Set<string>();
  const picked: CompareRestaurantRef[] = [];
  for (const [nameParam, cityParam] of slots) {
    const restaurantName = routeParam(nameParam).slice(0, RESTAURANT_NAME_MAX);
    const city = routeParam(cityParam).slice(0, CITY_MAX);
    if (!restaurantKey(restaurantName) || !cityKey(city)) continue;
    const id = compareRestaurantId(restaurantName, city);
    if (seen.has(id)) continue;
    seen.add(id);
    picked.push({ restaurantName, city });
    if (picked.length >= COMPARE_RESTAURANT_LIMIT) break;
  }
  return picked;
}

export function compareRestaurantParams(
  mode: CompareMode,
  restaurants: CompareRestaurantRef[],
): Record<string, string> {
  const next: Record<string, string> = {
    mode: mode === 'restaurants' ? 'restaurants' : '',
    r1: '',
    c1: '',
    r2: '',
    c2: '',
    r3: '',
    c3: '',
  };
  if (mode !== 'restaurants') return next;
  restaurants.slice(0, COMPARE_RESTAURANT_LIMIT).forEach((row, index) => {
    const slot = index + 1;
    next[`r${slot}`] = row.restaurantName;
    next[`c${slot}`] = row.city;
  });
  return next;
}

function parseSpot(row: unknown): ComparedDishSpot | null {
  if (!row || typeof row !== 'object') return null;
  const spot = row as Record<string, unknown>;
  const restaurant = asText(spot.restaurant_key);
  const city = asText(spot.city_key);
  if (!restaurant || !city) return null;
  const score = asFinite(spot.score);
  const band = asBand(spot.band, score);
  return {
    restaurantKey: restaurant,
    cityKey: city,
    typicalPrice: asFinite(spot.typical_price),
    typicalCalories:
      asFinite(spot.typical_calories) == null ? null : Math.round(asFinite(spot.typical_calories) ?? 0),
    caloriesPerDollar: asFinite(spot.calories_per_dollar),
    score,
    band,
    bandLabel: score == null ? null : bitterBandLabel(score),
    confidence: asConfidence(spot.confidence),
    sampleCount: Math.max(0, Math.floor(asFinite(spot.sample_count) ?? 0)),
  };
}

function parseRestaurant(row: unknown): ComparedRestaurant | null {
  if (!row || typeof row !== 'object') return null;
  const item = row as Record<string, unknown>;
  const key = asText(item.restaurant_key);
  const city = asText(item.city_key);
  if (!key || !city) return null;
  const score = asFinite(item.score);
  const band = asBand(item.band, score);
  return {
    restaurantKey: key,
    cityKey: city,
    restaurantName: asText(item.restaurant_name) || key,
    city: asText(item.city) || city,
    score,
    band,
    bandLabel: score == null ? null : bitterBandLabel(score),
    confidence: asConfidence(item.confidence),
    sampleCount: Math.max(0, Math.floor(asFinite(item.sample_count) ?? 0)),
    tasteScore: asFinite(item.taste_score),
    qualityScore: asFinite(item.quality_score),
    valueScore: asFinite(item.value_score),
    typicalPrice: asFinite(item.typical_price),
    caloriesPerDollar: asFinite(item.calories_per_dollar),
    pricedSampleCount: Math.max(0, Math.floor(asFinite(item.priced_sample_count) ?? 0)),
    scoreDelta: asFinite(item.score_delta),
    sparkline: asSparkline(item.sparkline),
  };
}

export function restaurantCompareFromPayload(payload: unknown): RestaurantCompareResult {
  const body = (payload ?? {}) as ComparePayload;
  const restaurants = Array.isArray(body.restaurants)
    ? body.restaurants.map(parseRestaurant).filter((row): row is ComparedRestaurant => row != null)
    : [];
  const sharedDishes = Array.isArray(body.shared_dishes)
    ? body.shared_dishes
        .map((row) => {
          if (!row || typeof row !== 'object') return null;
          const dish = row as Record<string, unknown>;
          const itemKey = asText(dish.item_key);
          if (!itemKey) return null;
          const spots = Array.isArray(dish.spots)
            ? dish.spots.map(parseSpot).filter((spot): spot is ComparedDishSpot => spot != null)
            : [];
          if (spots.length < 2) return null;
          return {
            itemKey,
            itemName: asText(dish.item_name) || itemKey,
            spots,
          };
        })
        .filter((row): row is ComparedSharedDish => row != null)
    : [];
  return { restaurants, sharedDishes };
}

function confident(row: ComparedRestaurant): boolean {
  return (
    row.score != null &&
    (row.confidence === 'med' || row.confidence === 'high') &&
    row.sampleCount >= 5
  );
}

function roundedScore(row: ComparedRestaurant): number | null {
  return row.score == null ? null : Number(formatBitterScore(row.score));
}

function tradeoffSentence(
  winner: ComparedRestaurant,
  others: ComparedRestaurant[],
  dishes: ComparedSharedDish[],
): string {
  const winnerName = restaurantDisplayName(winner.restaurantName, winner.city);
  const rival = others[0];
  if (!rival) {
    return `${winnerName} leads on the overall score.`;
  }
  const rivalName = restaurantDisplayName(rival.restaurantName, rival.city);
  const parts: string[] = [];
  if (
    winner.tasteScore != null &&
    rival.tasteScore != null &&
    rival.tasteScore > winner.tasteScore
  ) {
    parts.push(`${rivalName} tastes better`);
  }
  if (
    winner.qualityScore != null &&
    rival.qualityScore != null &&
    rival.qualityScore > winner.qualityScore
  ) {
    parts.push(`${rivalName} rates higher on quality`);
  }
  if (
    winner.valueScore != null &&
    rival.valueScore != null &&
    rival.valueScore > winner.valueScore
  ) {
    parts.push(`${rivalName} is the better value`);
  }
  if (
    winner.typicalPrice != null &&
    rival.typicalPrice != null &&
    rival.typicalPrice < winner.typicalPrice
  ) {
    parts.push(`${rivalName} is usually cheaper`);
  }
  const shared = dishes.find((dish) => {
    const winnerSpot = dish.spots.find(
      (spot) => spot.restaurantKey === winner.restaurantKey && spot.cityKey === winner.cityKey,
    );
    const rivalSpot = dish.spots.find(
      (spot) => spot.restaurantKey === rival.restaurantKey && spot.cityKey === rival.cityKey,
    );
    return (
      winnerSpot?.typicalPrice != null &&
      rivalSpot?.typicalPrice != null &&
      rivalSpot.typicalPrice < winnerSpot.typicalPrice
    );
  });
  if (shared) {
    parts.push(`${shared.itemName} costs less at ${rivalName}`);
  }
  if (parts.length === 0) {
    return `${winnerName} leads on overall score, taste, quality, and value.`;
  }
  return `${winnerName} leads overall, but ${parts.join(', and ')}.`;
}

/** Deterministic recommendation. Ties stay ties. Low or missing data never names a confident winner. */
export function recommendRestaurants(
  restaurants: ComparedRestaurant[],
  dishes: ComparedSharedDish[] = [],
): RestaurantRecommendation {
  if (restaurants.length < 2) {
    return {
      kind: 'insufficient',
      winnerKeys: [],
      headline: 'Pick two restaurants',
      detail: 'Choose two or three places to compare scores, prices, and shared dishes.',
    };
  }

  const scored = restaurants.filter((row) => row.score != null);
  if (scored.length < 2 || restaurants.some((row) => !confident(row))) {
    return {
      kind: 'insufficient',
      winnerKeys: [],
      headline: 'Not enough data for a confident pick',
      detail:
        'One or more of these restaurants is missing a score or still has low confidence. Compare the numbers, and wait for more samples before treating any place as the winner.',
    };
  }

  const ranked = [...scored].sort((left, right) => {
    const scoreGap = (roundedScore(right) ?? 0) - (roundedScore(left) ?? 0);
    if (scoreGap !== 0) return scoreGap;
    return compareRestaurantId(left.restaurantName, left.city).localeCompare(
      compareRestaurantId(right.restaurantName, right.city),
    );
  });
  const top = roundedScore(ranked[0]);
  const leaders = ranked.filter((row) => roundedScore(row) === top);
  if (leaders.length > 1) {
    const names = leaders.map((row) => restaurantDisplayName(row.restaurantName, row.city));
    return {
      kind: 'tie',
      winnerKeys: leaders.map((row) => compareRestaurantId(row.restaurantName, row.city)),
      headline: 'These restaurants tie',
      detail: `${names.join(' and ')} share the same overall score. Use taste, price, or a shared dish to choose.`,
    };
  }

  const winner = ranked[0];
  const others = ranked.slice(1);
  return {
    kind: 'winner',
    winnerKeys: [compareRestaurantId(winner.restaurantName, winner.city)],
    headline: `${restaurantDisplayName(winner.restaurantName, winner.city)} is the stronger pick`,
    detail: tradeoffSentence(winner, others, dishes),
  };
}

export function trendLabel(delta: number | null): string {
  if (delta == null) return 'No recent trend';
  if (delta >= 1) return `Up ${formatBitterScore(delta)} in four weeks`;
  if (delta <= -1) return `Down ${formatBitterScore(Math.abs(delta))} in four weeks`;
  return 'Holding steady';
}
