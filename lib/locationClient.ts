import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { isDemoMode } from '@/lib/demo';
import {
  DEMO_LOCATION,
  DETECTED_CITY_STORAGE_KEY,
  cityFromGeocode,
  isFiniteCoordinate,
  permissionStateFrom,
  roundCoordinate,
  type DeviceLocation,
  type LocationPermissionState,
} from '@/lib/location';

export async function readDetectedCity(): Promise<string | null> {
  const stored = await AsyncStorage.getItem(DETECTED_CITY_STORAGE_KEY).catch(() => null);
  const city = stored?.trim() ?? '';
  return city.length > 0 ? city : null;
}

export async function writeDetectedCity(city: string | null): Promise<void> {
  const trimmed = city?.trim() ?? '';
  if (!trimmed) {
    await AsyncStorage.removeItem(DETECTED_CITY_STORAGE_KEY).catch(() => undefined);
    return;
  }
  await AsyncStorage.setItem(DETECTED_CITY_STORAGE_KEY, trimmed).catch(() => undefined);
}

export async function getLocationPermissionState(): Promise<LocationPermissionState> {
  if (isDemoMode()) return 'granted';
  try {
    const current = await Location.getForegroundPermissionsAsync();
    return permissionStateFrom(current.status);
  } catch {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.geolocation) {
      return 'undetermined';
    }
    return 'unavailable';
  }
}

export const LOCATION_TIMEOUT_MS = 12_000;
export const LOCATION_REFRESH_MS = 60_000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('location timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

let grantedWebPosition: {
  latitude: number;
  longitude: number;
  at: number;
} | null = null;

function webPermissionRequest(): Promise<LocationPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve('unavailable');
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('unavailable'), 30_000);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          clearTimeout(timer);
          const latitude = position.coords.latitude;
          const longitude = position.coords.longitude;
          if (isFiniteCoordinate(latitude, longitude)) {
            grantedWebPosition = { ...roundCoordinate(latitude, longitude), at: Date.now() };
          } else {
            resolve('unavailable');
            return;
          }
          resolve('granted');
        },
        (error) => {
          clearTimeout(timer);
          resolve(error.code === 1 ? 'denied' : 'unavailable');
        },
        { enableHighAccuracy: false, maximumAge: 60_000, timeout: 30_000 },
      );
    } catch {
      clearTimeout(timer);
      resolve('unavailable');
    }
  });
}

/** Ask only after the in-app rationale. Never call this on first launch. */
export async function requestForegroundLocationPermission(): Promise<LocationPermissionState> {
  if (isDemoMode()) return 'granted';
  if (Platform.OS === 'web') return webPermissionRequest();
  try {
    const current = await Location.requestForegroundPermissionsAsync();
    return permissionStateFrom(current.status);
  } catch {
    return 'unavailable';
  }
}

async function reverseGeocodeCity(latitude: number, longitude: number): Promise<string | null> {
  if (isDemoMode()) return DEMO_LOCATION.city;
  if (Platform.OS === 'web') return null;
  try {
    const rows = await withTimeout(Location.reverseGeocodeAsync({ latitude, longitude }), 5_000);
    return cityFromGeocode(rows[0]);
  } catch {
    return null;
  }
}

function webCurrentPosition(): Promise<{
  latitude: number;
  longitude: number;
} | null> {
  const recent = grantedWebPosition;
  grantedWebPosition = null;
  if (recent && Date.now() - recent.at < LOCATION_REFRESH_MS) {
    return Promise.resolve({
      latitude: recent.latitude,
      longitude: recent.longitude,
    });
  }
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          clearTimeout(timer);
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        },
        () => {
          clearTimeout(timer);
          resolve(null);
        },
        {
          enableHighAccuracy: false,
          maximumAge: 60_000,
          timeout: LOCATION_TIMEOUT_MS,
        },
      );
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/**
 * Foreground fix, rounded to ~1 km. Precise coordinates stay on device
 * only long enough to round. Nothing here is logged.
 */
export async function readForegroundLocation(): Promise<DeviceLocation | null> {
  if (isDemoMode()) {
    const rounded = roundCoordinate(DEMO_LOCATION.latitude, DEMO_LOCATION.longitude);
    await writeDetectedCity(DEMO_LOCATION.city);
    return { ...rounded, city: DEMO_LOCATION.city };
  }

  let latitude: number | null = null;
  let longitude: number | null = null;
  try {
    if (Platform.OS === 'web') {
      const position = await webCurrentPosition();
      latitude = position?.latitude ?? null;
      longitude = position?.longitude ?? null;
    } else {
      const position = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
        LOCATION_TIMEOUT_MS,
      );
      latitude = position.coords.latitude;
      longitude = position.coords.longitude;
    }
  } catch {
    return null;
  }

  if (!isFiniteCoordinate(latitude, longitude) || latitude == null || longitude == null) {
    return null;
  }

  const rounded = roundCoordinate(latitude, longitude);
  const city = await reverseGeocodeCity(rounded.latitude, rounded.longitude);
  if (city) await writeDetectedCity(city);
  return { ...rounded, city };
}

let cachedFix: { fix: DeviceLocation; at: number } | null = null;
let pendingFix: Promise<DeviceLocation | null> | null = null;
let cacheGeneration = 0;

export function clearForegroundLocationCache(): void {
  cacheGeneration += 1;
  cachedFix = null;
  pendingFix = null;
  grantedWebPosition = null;
}

/** Share one rounded foreground fix between screens for a minute. */
export async function readThrottledForegroundLocation(): Promise<DeviceLocation | null> {
  if (cachedFix) {
    const age = Date.now() - cachedFix.at;
    if (age >= 0 && age < LOCATION_REFRESH_MS) return cachedFix.fix;
  }
  if (pendingFix) return pendingFix;
  const generation = cacheGeneration;
  const request = readForegroundLocation()
    .then((fix) => {
      if (generation !== cacheGeneration) return null;
      if (fix) cachedFix = { fix, at: Date.now() };
      return fix;
    })
    .finally(() => {
      if (pendingFix === request) pendingFix = null;
    });
  pendingFix = request;
  return request;
}

/** Rounded pin for a receipt save. Does not prompt. Null if location is not already granted. */
export async function readGrantedRoundedCoordinates(): Promise<{
  latitude: number;
  longitude: number;
} | null> {
  const permission = await getLocationPermissionState();
  if (permission !== 'granted') return null;
  const fix = await readThrottledForegroundLocation();
  if (!fix) return null;
  return { latitude: fix.latitude, longitude: fix.longitude };
}

export async function openLocationSettings(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Linking.openSettings();
  } catch {
    // The saved city remains available.
  }
}
