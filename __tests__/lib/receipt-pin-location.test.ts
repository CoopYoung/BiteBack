import { Platform } from 'react-native';
import * as Location from 'expo-location';
import {
  clearForegroundLocationCache,
  readGrantedRoundedCoordinates,
} from '@/lib/locationClient';

jest.mock('@/lib/demo', () => ({ isDemoMode: jest.fn(() => false) }));

describe('receipt location on save', () => {
  const originalPlatform = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    clearForegroundLocationCache();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  });

  afterEach(() => {
    clearForegroundLocationCache();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
  });

  it.each(['denied', 'undetermined'])('does not prompt or read location when permission is %s', async (status) => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status });
    await expect(readGrantedRoundedCoordinates()).resolves.toBeNull();
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('returns a rounded foreground fix and stops using it after permission is revoked', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: { latitude: 30.2672, longitude: -97.7431 },
    });
    await expect(readGrantedRoundedCoordinates()).resolves.toEqual({ latitude: 30.27, longitude: -97.74 });
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });
    await expect(readGrantedRoundedCoordinates()).resolves.toBeNull();
    expect(Location.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(0);
  });

  it('saves without a pin when the location read fails', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (Location.getCurrentPositionAsync as jest.Mock).mockRejectedValue(new Error('unavailable'));
    await expect(readGrantedRoundedCoordinates()).resolves.toBeNull();
  });
});
