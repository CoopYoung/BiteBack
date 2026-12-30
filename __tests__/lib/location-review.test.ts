
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import {
  clearForegroundLocationCache,
  getLocationPermissionState,
  LOCATION_REFRESH_MS,
  LOCATION_TIMEOUT_MS,
  readForegroundLocation,
  readThrottledForegroundLocation,
  requestForegroundLocationPermission,
} from '@/lib/locationClient';

jest.mock('@/lib/demo', () => ({ isDemoMode: jest.fn(() => false) }));

describe('location fallbacks and throttling', () => {
  const originalPlatform = Platform.OS;
  const originalNavigator = Object.getOwnPropertyDescriptor(global, 'navigator');

  beforeEach(() => {
    jest.clearAllMocks();
    clearForegroundLocationCache();
    (Location.getCurrentPositionAsync as jest.Mock).mockReset().mockResolvedValue({
      coords: { latitude: 30.2672, longitude: -97.7431 },
    });
    (Location.reverseGeocodeAsync as jest.Mock).mockResolvedValue([{ city: 'Austin' }]);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    clearForegroundLocationCache();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    if (originalNavigator) Object.defineProperty(global, 'navigator', originalNavigator);
  });

  function setWeb(getCurrentPosition: jest.Mock) {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    Object.defineProperty(global, 'navigator', {
      configurable: true,
      value: { geolocation: { getCurrentPosition } },
    });
  }

  it('deduplicates concurrent reads and reuses a rounded fix for one minute', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const [a, b] = await Promise.all([
      readThrottledForegroundLocation(),
      readThrottledForegroundLocation(),
    ]);
    expect(a).toEqual({ latitude: 30.27, longitude: -97.74, city: 'Austin' });
    expect(b).toBe(a);
    await readThrottledForegroundLocation();
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + LOCATION_REFRESH_MS);
    await readThrottledForegroundLocation();
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(2);
  });

  it('gives up on a native fix that never resolves', async () => {
    jest.useFakeTimers();
    (Location.getCurrentPositionAsync as jest.Mock).mockReturnValue(new Promise(() => {}));
    const result = readForegroundLocation();
    await jest.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    await expect(result).resolves.toBeNull();
  });

  it('uses bounded browser geolocation and reuses the permission fix', async () => {
    const get = jest.fn((success: (p: unknown) => void) => {
      success({ coords: { latitude: 30.2672, longitude: -97.7431 } });
    });
    setWeb(get);
    await expect(requestForegroundLocationPermission()).resolves.toBe('granted');
    await expect(readForegroundLocation()).resolves.toEqual({
      latitude: 30.27, longitude: -97.74, city: null,
    });
    expect(get).toHaveBeenCalledTimes(1);
    await readForegroundLocation();
    expect(get).toHaveBeenCalledTimes(2);
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
    expect(get).toHaveBeenLastCalledWith(expect.any(Function), expect.any(Function), {
      enableHighAccuracy: false,
      maximumAge: 60_000,
      timeout: LOCATION_TIMEOUT_MS,
    });
  });

  it('reports browser denial and missing browser location', async () => {
    setWeb(jest.fn((_success: unknown, failure: (e: unknown) => void) => failure({ code: 1 })));
    await expect(requestForegroundLocationPermission()).resolves.toBe('denied');
    await expect(readForegroundLocation()).resolves.toBeNull();
    setWeb(jest.fn((_success: unknown, failure: (e: unknown) => void) => failure({ code: 3 })));
    await expect(requestForegroundLocationPermission()).resolves.toBe('unavailable');
    (Location.getForegroundPermissionsAsync as jest.Mock).mockRejectedValueOnce(new Error('none'));
    Object.defineProperty(global, 'navigator', { configurable: true, value: {} });
    await expect(getLocationPermissionState()).resolves.toBe('unavailable');
    await expect(requestForegroundLocationPermission()).resolves.toBe('unavailable');
  });
});
