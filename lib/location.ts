/** About 1 km. Two decimal degrees is ~1.1 km of latitude. */
export const LOCATION_COORD_DECIMALS = 2;
export const NEARBY_DEFAULT_RADIUS_KM = 5;
export const NEARBY_MAX_RADIUS_KM = 25;
export const NEARBY_LIST_LIMIT = 50;

/** Downtown Austin. Demo mode never reads the device GPS. */
export const DEMO_LOCATION = {
  latitude: 30.27,
  longitude: -97.74,
  city: 'Austin',
} as const;

export const DETECTED_CITY_STORAGE_KEY = 'location:detectedCity';

export type LocationPermissionState = 'undetermined' | 'granted' | 'denied' | 'unavailable';

export interface RoundedCoordinate {
  latitude: number;
  longitude: number;
}

export interface DeviceLocation extends RoundedCoordinate {
  city: string | null;
}

export function isFiniteCoordinate(latitude: unknown, longitude: unknown): boolean {
  return (
    typeof latitude === 'number'
    && typeof longitude === 'number'
    && Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && latitude >= -90
    && latitude <= 90
    && longitude >= -180
    && longitude <= 180
  );
}

/** Round to ~1 km so a nearby query never carries a precise fix. */
export function roundCoordinate(latitude: number, longitude: number): RoundedCoordinate {
  const factor = 10 ** LOCATION_COORD_DECIMALS;
  return {
    latitude: Math.round(latitude * factor) / factor,
    longitude: Math.round(longitude * factor) / factor,
  };
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function formatDistanceKm(distanceKm: number | null | undefined): string {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return '';
  if (distanceKm < 1) return `${Math.max(1, Math.round(distanceKm * 1000))} m`;
  return `${distanceKm.toFixed(1)} km`;
}

export function permissionStateFrom(status: string | null | undefined): LocationPermissionState {
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  if (status === 'undetermined') return 'undetermined';
  return 'unavailable';
}

export function cityFromGeocode(result: {
  city?: string | null;
  subregion?: string | null;
  district?: string | null;
  region?: string | null;
} | null | undefined): string | null {
  if (!result) return null;
  const city = result.city?.trim()
    || result.subregion?.trim()
    || result.district?.trim()
    || result.region?.trim()
    || '';
  return city.length > 0 ? city : null;
}
