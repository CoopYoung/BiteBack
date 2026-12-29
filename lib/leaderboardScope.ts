import { cityKey } from '@/lib/restaurantKeys';
import { normalizeCountryCode } from '@/lib/countries';
import { utcWeekStart } from '@/lib/discover';
import {
  BITTER_CONFIDENCE_MED_MIN,
  bitterConfidence,
  type BitterConfidence,
} from '@/lib/bitterScale';

export const LEADERBOARD_SCOPES = ['global', 'country', 'city'] as const;
export type LeaderboardScope = (typeof LEADERBOARD_SCOPES)[number];

export const LEADERBOARD_BOARDS = ['diners', 'restaurants'] as const;
export type LeaderboardBoard = (typeof LEADERBOARD_BOARDS)[number];

export const LEADERBOARD_PERIODS = ['weekly', 'alltime'] as const;
export type LeaderboardPeriod = (typeof LEADERBOARD_PERIODS)[number];

export const LEADERBOARD_PAGE_SIZE = 50;
export const LEADERBOARD_PAGE_MAX = 100;
export const LEADERBOARD_OFFSET_MAX = 10000;

/** Same floor as Bitter Scale medium confidence. */
export const RESTAURANT_LEADERBOARD_MIN_SAMPLES = BITTER_CONFIDENCE_MED_MIN;

export interface ScopeProfile {
  city?: string | null;
  country?: string | null;
}

/** City when the diner has one, otherwise country, otherwise global. */
export function defaultLeaderboardScope(profile: ScopeProfile | null | undefined): LeaderboardScope {
  if (profile?.city?.trim()) return 'city';
  if (normalizeCountryCode(profile?.country)) return 'country';
  return 'global';
}

export function isLeaderboardScope(value: string): value is LeaderboardScope {
  return (LEADERBOARD_SCOPES as readonly string[]).includes(value);
}

export function isLeaderboardPeriod(value: string): value is LeaderboardPeriod {
  return (LEADERBOARD_PERIODS as readonly string[]).includes(value);
}

export function clampLeaderboardPage(limit?: number, offset?: number): { limit: number; offset: number } {
  const rawLimit = typeof limit === 'number' && Number.isFinite(limit) ? Math.floor(limit) : LEADERBOARD_PAGE_SIZE;
  const rawOffset = typeof offset === 'number' && Number.isFinite(offset) ? Math.floor(offset) : 0;
  return {
    limit: Math.min(LEADERBOARD_PAGE_MAX, Math.max(1, rawLimit)),
    offset: Math.min(LEADERBOARD_OFFSET_MAX, Math.max(0, rawOffset)),
  };
}

export function utcWeekStartMs(at: Date = new Date()): number {
  return Date.parse(`${utcWeekStart(at)}T00:00:00.000Z`);
}

export function inUtcWeek(iso: string, at: Date = new Date()): boolean {
  const when = Date.parse(iso);
  if (Number.isNaN(when)) return false;
  return when >= utcWeekStartMs(at);
}

export function restaurantQualifies(sampleCount: number, confidence?: BitterConfidence | string | null): boolean {
  if (sampleCount < RESTAURANT_LEADERBOARD_MIN_SAMPLES) return false;
  const level = confidence ?? bitterConfidence(sampleCount);
  return level === 'med' || level === 'high';
}

export function dinerMatchesScope(
  person: { city?: string | null; country?: string | null },
  scope: LeaderboardScope,
  viewer: ScopeProfile,
): boolean {
  if (scope === 'global') return true;
  if (scope === 'city') {
    const city = viewer.city?.trim() ?? '';
    return city.length > 0 && person.city === city;
  }
  const country = normalizeCountryCode(viewer.country);
  return country != null && normalizeCountryCode(person.country) === country;
}

export function restaurantMatchesScope(
  spot: { city?: string | null; cityKey?: string | null; country?: string | null },
  scope: LeaderboardScope,
  viewer: ScopeProfile,
): boolean {
  if (scope === 'global') return true;
  if (scope === 'city') {
    const city = viewer.city?.trim() ?? '';
    if (!city) return false;
    const spotKey = spot.cityKey || cityKey(spot.city);
    return spotKey === cityKey(city);
  }
  const country = normalizeCountryCode(viewer.country);
  return country != null && normalizeCountryCode(spot.country) === country;
}

export function rankByScoreThenId<T extends { score: number; id: string }>(rows: T[]): Array<T & { rank: number }> {
  const sorted = [...rows].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    if (left.id < right.id) return -1;
    if (left.id > right.id) return 1;
    return 0;
  });
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}
