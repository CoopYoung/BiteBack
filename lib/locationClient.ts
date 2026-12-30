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

/** Ask only after the in-app rationale. Never call this on first launch. */
export async function requestForegroundLocationPermission(): Promise<LocationPermissionState> {
  if (isDemoMode()) return 'granted';
  try {
    const current = await Location.requestForegroundPermissionsAsync();
    return permissionStateFrom(current.status);
  } catch {
    return 'unavailable';
  }
}

async function reverseGeocodeCity(latitude: number, longitude: number): Promise<string | null> {
  if (isDemoMode()) return DEMO_LOCATION.city;
  try {
    const rows = await Location.reverseGeocodeAsync({ latitude, longitude });
    return cityFromGeocode(rows[0]);
  } catch {
    return null;
  }
}

function webCurrentPosition(): Promise<{ latitude: number; longitude: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 },
    );
  });
}

/**
 * Foreground fix, rounded to ~1 km. Precise coordinates stay on device
 * only long enough to round and reverse-geocode. Nothing here is logged.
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
    const position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    latitude = position.coords.latitude;
    longitude = position.coords.longitude;
  } catch {
    if (Platform.OS === 'web') {
      const fallback = await webCurrentPosition();
      latitude = fallback?.latitude ?? null;
      longitude = fallback?.longitude ?? null;
    }
  }

  if (!isFiniteCoordinate(latitude, longitude) || latitude == null || longitude == null) {
    return null;
  }

  const rounded = roundCoordinate(latitude, longitude);
  const city = await reverseGeocodeCity(rounded.latitude, rounded.longitude);
  if (city) await writeDetectedCity(city);
  return { ...rounded, city };
}

export async function openLocationSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Web and some hosts cannot open system settings.
  }
}
