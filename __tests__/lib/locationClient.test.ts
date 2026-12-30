import * as Location from 'expo-location';
import {
  getLocationPermissionState,
  readForegroundLocation,
  requestForegroundLocationPermission,
} from '@/lib/locationClient';

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
}));

describe('location client permission states', () => {
  beforeEach(() => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'undetermined',
      granted: false,
    });
    (Location.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
    });
    (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: { latitude: 30.2672, longitude: -97.7431 },
    });
    (Location.reverseGeocodeAsync as jest.Mock).mockResolvedValue([{ city: 'Austin' }]);
  });

  it('reports undetermined before a prompt', async () => {
    await expect(getLocationPermissionState()).resolves.toBe('undetermined');
  });

  it('reports denied after the system prompt', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
      granted: false,
    });
    await expect(getLocationPermissionState()).resolves.toBe('denied');
  });

  it('requests foreground permission only when asked', async () => {
    await expect(requestForegroundLocationPermission()).resolves.toBe('granted');
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalled();
  });

  it('returns a rounded fix and a reverse-geocoded city', async () => {
    await expect(readForegroundLocation()).resolves.toEqual({
      latitude: 30.27,
      longitude: -97.74,
      city: 'Austin',
    });
  });
});
