import { supabase } from '@/lib/supabase';
import { demoListNearbyRestaurants, isDemoMode } from '@/lib/demo';
import { withOfflineCache } from '@/lib/api/cache';
import {
  NEARBY_DEFAULT_RADIUS_KM,
  NEARBY_LIST_LIMIT,
  isFiniteCoordinate,
  roundCoordinate,
} from '@/lib/location';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { bitterBand, type BitterBand, type BitterConfidence } from '@/lib/bitterScale';
function asFinite(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export type NearbySignal = 'go' | 'avoid';

export interface NearbyRestaurant {
  restaurantKey: string;
  cityKey: string;
  restaurantName: string;
  city: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  score: number | null;
  band: BitterBand | null;
  confidence: BitterConfidence | null;
  sampleCount: number;
  signal: NearbySignal | null;
}

interface NearbyRow {
  restaurant_key?: unknown;
  city_key?: unknown;
  restaurant_name?: unknown;
  city?: unknown;
  location_lat?: unknown;
  location_lng?: unknown;
  distance_km?: unknown;
  score?: unknown;
  band?: unknown;
  confidence?: unknown;
  sample_count?: unknown;
  signal?: unknown;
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

function asSignal(value: unknown): NearbySignal | null {
  if (value === 'go' || value === 'avoid') return value;
  return null;
}

function asNearby(row: NearbyRow): NearbyRestaurant | null {
  const key = typeof row.restaurant_key === 'string' ? row.restaurant_key : '';
  const latitude = asFinite(row.location_lat);
  const longitude = asFinite(row.location_lng);
  const distanceKm = asFinite(row.distance_km);
  if (!key || latitude == null || longitude == null || distanceKm == null) {
    return null;
  }
  const score = asFinite(row.score);
  return {
    restaurantKey: key,
    cityKey: typeof row.city_key === 'string' ? row.city_key : '',
    restaurantName:
      typeof row.restaurant_name === 'string' && row.restaurant_name
        ? row.restaurant_name
        : key,
    city: typeof row.city === 'string' ? row.city : '',
    latitude,
    longitude,
    distanceKm,
    score,
    band: asBand(row.band, score),
    confidence: asConfidence(row.confidence),
    sampleCount: Math.max(0, Math.floor(asFinite(row.sample_count) ?? 0)),
    signal: asSignal(row.signal),
  };
}

export async function fetchNearbyRestaurants(
  latitude: number,
  longitude: number,
  options: { radiusKm?: number; limit?: number } = {},
): Promise<NearbyRestaurant[]> {
  if (!isFiniteCoordinate(latitude, longitude)) return [];
  const rounded = roundCoordinate(latitude, longitude);
  const radiusKm = options.radiusKm ?? NEARBY_DEFAULT_RADIUS_KM;
  const limit = options.limit ?? NEARBY_LIST_LIMIT;
  if (isDemoMode()) {
    return demoListNearbyRestaurants(rounded.latitude, rounded.longitude, radiusKm, limit);
  }
  return withOfflineCache(
    `cache:nearby:${rounded.latitude}:${rounded.longitude}:${radiusKm}:${limit}`,
    async () => {
      const { data, error } = await supabase.rpc('list_nearby_restaurants', {
        p_lat: rounded.latitude,
        p_lng: rounded.longitude,
        p_radius_km: radiusKm,
        p_limit: limit,
      });
      if (error) throw error;
      return ((data ?? []) as NearbyRow[])
        .map(asNearby)
        .filter((row): row is NearbyRestaurant => row != null);
    },
    'Failed to fetch nearby restaurants',
    { skipUnreadableCache: true },
  );
}

export function nearbyRestaurantId(row: NearbyRestaurant): string {
  return `${restaurantKey(row.restaurantName)}|${cityKey(row.city)}`;
}
