import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { isDemoMode } from '@/lib/demo';
import {
  getLocationPermissionState,
  openLocationSettings,
  readDetectedCity,
  readForegroundLocation,
  requestForegroundLocationPermission,
  writeDetectedCity,
} from '@/lib/locationClient';

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
}));

describe('location client branches', () => {
  beforeEach(() => {
    (isDemoMode as jest.Mock).mockReturnValue(false);
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
    });
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
      granted: false,
    });
    (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: { latitude: 30.2672, longitude: -97.7431 },
    });
    (Location.reverseGeocodeAsync as jest.Mock).mockResolvedValue([{ city: 'Austin' }]);
  });

  it('reads and clears a stored city name', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('Austin');
    await expect(readDetectedCity()).resolves.toBe('Austin');
    await writeDetectedCity('  ');
    expect(AsyncStorage.removeItem).toHaveBeenCalled();
    await writeDetectedCity('Dallas');
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });

  it('uses the demo fix without reading the device', async () => {
    (isDemoMode as jest.Mock).mockReturnValue(true);
    await expect(getLocationPermissionState()).resolves.toBe('granted');
    await expect(requestForegroundLocationPermission()).resolves.toBe('granted');
    await expect(readForegroundLocation()).resolves.toEqual({
      latitude: 30.27,
      longitude: -97.74,
      city: 'Austin',
    });
  });

  it('falls back when permission APIs throw', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockRejectedValue(new Error('nope'));
    await expect(getLocationPermissionState()).resolves.toBe('unavailable');
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockRejectedValue(new Error('nope'));
    await expect(requestForegroundLocationPermission()).resolves.toBe('unavailable');
  });

  it('returns null when the fix is missing', async () => {
    (Location.getCurrentPositionAsync as jest.Mock).mockRejectedValue(new Error('timeout'));
    await expect(readForegroundLocation()).resolves.toBeNull();
  });

  it('keeps going when reverse geocode fails', async () => {
    (Location.reverseGeocodeAsync as jest.Mock).mockRejectedValue(new Error('geo'));
    await expect(readForegroundLocation()).resolves.toEqual({
      latitude: 30.27,
      longitude: -97.74,
      city: null,
    });
  });

  it('opens settings without throwing', async () => {
    await expect(openLocationSettings()).resolves.toBeUndefined();
  });

  it('reports web geolocation as undetermined when the native API throws', async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    (Location.getForegroundPermissionsAsync as jest.Mock).mockRejectedValue(new Error('web'));
    Object.defineProperty(global, 'navigator', {
      configurable: true,
      value: { geolocation: {} },
    });
    await expect(getLocationPermissionState()).resolves.toBe('undetermined');
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
  });
});
