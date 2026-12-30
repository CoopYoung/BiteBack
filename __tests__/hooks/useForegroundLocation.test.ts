import { act, renderHook } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { useForegroundLocation } from '@/hooks/useForegroundLocation';

describe('useForegroundLocation', () => {
  it('shows a rationale before requesting permission', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'undetermined',
      granted: false,
    });
    const { result } = renderHook(() => useForegroundLocation());
    await act(async () => {
      await result.current.begin();
    });
    expect(result.current.phase).toBe('rationale');
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('falls back when permission is denied', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
      granted: false,
    });
    const { result } = renderHook(() => useForegroundLocation());
    await act(async () => {
      await result.current.begin();
    });
    expect(result.current.phase).toBe('denied');
  });

  it('reads a fix after the diner continues', async () => {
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
    const { result } = renderHook(() => useForegroundLocation());
    await act(async () => {
      await result.current.begin();
    });
    await act(async () => {
      await result.current.confirmRationale();
    });
    expect(result.current.phase).toBe('ready');
    expect(result.current.location?.city).toBe('Austin');
    act(() => {
      result.current.dismissRationale();
    });
    expect(result.current.phase).toBe('idle');
  });

  it('clears a previous fix when permission is revoked', async () => {
    const { clearForegroundLocationCache } =
      require('@/lib/locationClient') as typeof import('@/lib/locationClient');
    clearForegroundLocationCache();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (Location.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: { latitude: 30.2672, longitude: -97.7431 },
    });
    (Location.reverseGeocodeAsync as jest.Mock).mockResolvedValue([{ city: 'Austin' }]);
    const { result } = renderHook(() => useForegroundLocation());
    await act(async () => { await result.current.begin(); });
    expect(result.current.location).not.toBeNull();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });
    await act(async () => { await result.current.begin(); });
    expect(result.current.phase).toBe('denied');
    expect(result.current.location).toBeNull();
  });

});
