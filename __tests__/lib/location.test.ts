import {
  DEMO_LOCATION,
  cityFromGeocode,
  formatDistanceKm,
  haversineKm,
  permissionStateFrom,
  roundCoordinate,
} from '@/lib/location';

describe('location helpers', () => {
  it('rounds coordinates to about 1 km', () => {
    expect(roundCoordinate(30.2672, -97.7431)).toEqual({
      latitude: 30.27,
      longitude: -97.74,
    });
  });

  it('maps permission strings', () => {
    expect(permissionStateFrom('granted')).toBe('granted');
    expect(permissionStateFrom('denied')).toBe('denied');
    expect(permissionStateFrom('undetermined')).toBe('undetermined');
    expect(permissionStateFrom('blocked')).toBe('unavailable');
  });

  it('formats distance labels', () => {
    expect(formatDistanceKm(0.42)).toBe('420 m');
    expect(formatDistanceKm(1.26)).toBe('1.3 km');
    expect(formatDistanceKm(null)).toBe('');
  });

  it('reads a city from a reverse geocode result', () => {
    expect(cityFromGeocode({ city: 'Austin' })).toBe('Austin');
    expect(cityFromGeocode({ subregion: 'Travis County' })).toBe('Travis County');
    expect(cityFromGeocode({})).toBeNull();
  });

  it('measures a short Austin hop in kilometers', () => {
    const km = haversineKm(30.27, -97.74, 30.2672, -97.7431);
    expect(km).toBeGreaterThan(0);
    expect(km).toBeLessThan(1);
    expect(DEMO_LOCATION.city).toBe('Austin');
  });
});
