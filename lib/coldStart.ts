import { BITTER_CONFIDENCE_MED_MIN } from '@/lib/bitterScale';
import { BITTER_USER_RECEIPT_CAP } from '@/lib/bitterWeights';
import { DISCOVER_GO_NOW_MIN_SAMPLES } from '@/lib/discover';
import { DISH_DETAIL_MIN_SAMPLES } from '@/lib/dishDetail';
import { RESTAURANT_LEADERBOARD_MIN_SAMPLES } from '@/lib/leaderboardScope';
import { cityKey } from '@/lib/restaurantKeys';

/** Go now / Avoid unlock at the same sample floor as medium confidence. */
export const CITY_GO_AVOID_MIN_SAMPLES = DISCOVER_GO_NOW_MIN_SAMPLES;
/**
 * One diner can contribute at most 4 receipts to one restaurant, so a
 * 5-sample Go/Avoid row needs at least 2 distinct diners.
 */
export const CITY_GO_AVOID_MIN_DINERS = Math.ceil(
  CITY_GO_AVOID_MIN_SAMPLES / BITTER_USER_RECEIPT_CAP,
);
export const CITY_RESTAURANT_LEADERBOARD_MIN_SAMPLES = RESTAURANT_LEADERBOARD_MIN_SAMPLES;
export const CITY_DINER_LEADERBOARD_MIN_DINERS = 1;
export const CITY_PRICE_MIN_SAMPLES = DISH_DETAIL_MIN_SAMPLES;
export const CITY_FALLBACK_LIMIT = 5;
export const EDITOR_PICK_NOTE_MAX = 140;
export const EDITOR_PICK_LIMIT = 8;

export interface CityProgress {
  city: string;
  cityKey: string;
  country: string | null;
  scanCount: number;
  backedScanCount: number;
  unbackedScanCount: number;
  dinerCount: number;
  restaurantCount: number;
  scansNeeded: number;
  dinersNeeded: number;
  goAvoidUnlocked: boolean;
  dinerLeaderboardUnlocked: boolean;
  restaurantLeaderboardUnlocked: boolean;
  sparse: boolean;
  fallbackCities: FallbackCity[];
  editorPicks: EditorPick[];
}

export interface FallbackCity {
  city: string;
  cityKey: string;
  scanCount: number;
  dinerCount: number;
}

export interface EditorPick {
  id: string;
  city: string;
  cityKey: string;
  restaurantName: string;
  note: string;
}

export interface CityProgressInput {
  scanCount: number;
  backedScanCount: number;
  dinerCount: number;
  goAvoidUnlocked?: boolean;
  dinerLeaderboardUnlocked?: boolean;
  restaurantLeaderboardUnlocked?: boolean;
}

export function remainingToward(have: number, need: number): number {
  const current = Number.isFinite(have) ? Math.max(0, Math.floor(have)) : 0;
  const target = Number.isFinite(need) ? Math.max(0, Math.floor(need)) : 0;
  return Math.max(0, target - current);
}

export function cityGoAvoidUnlocked(input: {
  backedScanCount: number;
  dinerCount: number;
  qualifyingRestaurants?: number;
}): boolean {
  if ((input.qualifyingRestaurants ?? 0) > 0) return true;
  // City-wide totals are not enough. Go now and Avoid need one restaurant
  // to meet the sample and diner floors.
  return false;
}

export function cityIsSparse(input: CityProgressInput): boolean {
  if (input.goAvoidUnlocked === true) return false;
  if (input.goAvoidUnlocked === false) return true;
  return !cityGoAvoidUnlocked({
    backedScanCount: input.backedScanCount,
    dinerCount: input.dinerCount,
  });
}

export function cityProgressFromCounts(input: {
  city: string;
  country?: string | null;
  scanCount: number;
  backedScanCount: number;
  unbackedScanCount?: number;
  dinerCount: number;
  restaurantCount?: number;
  qualifyingRestaurants?: number;
  goAvoidUnlocked?: boolean;
  fallbackCities?: FallbackCity[];
  editorPicks?: EditorPick[];
}): CityProgress {
  const backedScanCount = Math.max(0, Math.floor(input.backedScanCount));
  const dinerCount = Math.max(0, Math.floor(input.dinerCount));
  const scanCount = Math.max(0, Math.floor(input.scanCount));
  const unbackedScanCount =
    input.unbackedScanCount == null
      ? Math.max(0, scanCount - backedScanCount)
      : Math.max(0, Math.floor(input.unbackedScanCount));
  const goAvoidUnlocked =
    input.goAvoidUnlocked ??
    cityGoAvoidUnlocked({
      backedScanCount,
      dinerCount,
      qualifyingRestaurants: input.qualifyingRestaurants,
    });
  const dinerLeaderboardUnlocked = dinerCount >= CITY_DINER_LEADERBOARD_MIN_DINERS;
  const restaurantLeaderboardUnlocked =
    (input.qualifyingRestaurants ?? 0) > 0 ||
    backedScanCount >= CITY_RESTAURANT_LEADERBOARD_MIN_SAMPLES;
  const sparse = !goAvoidUnlocked;
  return {
    city: input.city,
    cityKey: cityKey(input.city),
    country: input.country ?? null,
    scanCount,
    backedScanCount,
    unbackedScanCount,
    dinerCount,
    restaurantCount: Math.max(0, Math.floor(input.restaurantCount ?? 0)),
    scansNeeded: remainingToward(backedScanCount, CITY_GO_AVOID_MIN_SAMPLES),
    dinersNeeded: remainingToward(dinerCount, CITY_GO_AVOID_MIN_DINERS),
    goAvoidUnlocked,
    dinerLeaderboardUnlocked,
    restaurantLeaderboardUnlocked: (input.qualifyingRestaurants ?? 0) > 0,
    sparse,
    fallbackCities: sparse ? (input.fallbackCities ?? []).slice(0, CITY_FALLBACK_LIMIT) : [],
    editorPicks: sparse ? (input.editorPicks ?? []).slice(0, EDITOR_PICK_LIMIT) : [],
  };
}

export function rankFallbackCities(
  rows: FallbackCity[],
  currentCity: string,
  limit: number = CITY_FALLBACK_LIMIT,
): FallbackCity[] {
  const current = cityKey(currentCity);
  return [...rows]
    .filter((row) => row.cityKey && row.cityKey !== current && row.scanCount > 0)
    .sort((left, right) => {
      if (right.scanCount !== left.scanCount) return right.scanCount - left.scanCount;
      if (right.dinerCount !== left.dinerCount) return right.dinerCount - left.dinerCount;
      return left.city.localeCompare(right.city);
    })
    .slice(0, Math.max(0, limit));
}

export function cityInviteDeepLink(city: string): string {
  const trimmed = city.trim();
  if (!trimmed) return 'biteback://discover';
  return `biteback://discover?city=${encodeURIComponent(trimmed)}`;
}

export function cityInviteText(city: string): string {
  const label = city.trim() || 'this city';
  return `Help fill in ${label} on BiteBack. Scan a receipt and start the city's map: ${cityInviteDeepLink(city)}`;
}

export function cityProgressCopy(progress: CityProgress): { title: string; body: string } {
  const city = progress.city.trim() || 'This city';
  if (progress.scanCount === 0) {
    return {
      title: `${city} is just getting started`,
      body: `No scored scans yet. Be the first to rate a meal here by scanning a receipt. Go now and Avoid unlock after ${CITY_GO_AVOID_MIN_SAMPLES} backed scans from ${CITY_GO_AVOID_MIN_DINERS} diners at the same restaurant.`,
    };
  }
  const scans = progress.scanCount === 1 ? '1 scored scan' : `${progress.scanCount} scored scans`;
  const diners = progress.dinerCount === 1 ? '1 diner' : `${progress.dinerCount} diners`;
  const backed =
    progress.unbackedScanCount > 0
      ? ` ${progress.backedScanCount} of those scans are backed.`
      : '';
  const remaining: string[] = [];
  if (progress.scansNeeded > 0) {
    remaining.push(
      `${progress.scansNeeded} more backed ${progress.scansNeeded === 1 ? 'scan' : 'scans'}`,
    );
  }
  if (progress.dinersNeeded > 0) {
    remaining.push(
      `${progress.dinersNeeded} more ${progress.dinersNeeded === 1 ? 'diner' : 'diners'}`,
    );
  }
  const next =
    remaining.length > 0
      ? `Add your rating: at least ${remaining.join(' and ')} still needed at the same restaurant.`
      : 'Add another rating to help one restaurant reach that floor. City-wide totals can already look complete while every restaurant is still below the sample floor.';
  return {
    title: `${city} is still filling in`,
    body: `${city} has ${scans} from ${diners}.${backed} Go now and Avoid need ${CITY_GO_AVOID_MIN_SAMPLES} backed scans and ${CITY_GO_AVOID_MIN_DINERS} diners at the same restaurant. ${next}`,
  };
}

export function canShowCrowdPrice(sampleCount: number): boolean {
  return sampleCount >= CITY_PRICE_MIN_SAMPLES;
}

export function canShowCrowdScore(sampleCount: number, confidence?: string | null): boolean {
  if (sampleCount < BITTER_CONFIDENCE_MED_MIN) return false;
  if (confidence == null) return true;
  return confidence === 'med' || confidence === 'high';
}

export function isFirstScanInCity(
  receipts: Array<{ id: string; location_city?: string | null; total: number | string | null }>,
  city: string,
  receiptId: string,
): boolean {
  const match = cityKey(city);
  if (!match || !receiptId) return false;
  const scored = receipts.filter(
    (receipt) => Number(receipt.total) > 0 && cityKey(receipt.location_city) === match,
  );
  return scored.length === 1 && scored[0]?.id === receiptId;
}

export function clipEditorNote(note: string): string {
  return note.trim().slice(0, EDITOR_PICK_NOTE_MAX);
}
