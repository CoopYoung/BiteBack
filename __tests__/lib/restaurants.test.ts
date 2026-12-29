import {
  coordinate,
  matchRestaurantCrowd,
  nearbyRestaurantSpots,
  pinnedRestaurantSpots,
  toRestaurantSpot,
  type RestaurantSpot,
} from '@/lib/restaurants';

const taco: RestaurantSpot = {
  restaurantName: 'Taco Stand',
  city: 'Austin',
  latitude: 30.2672,
  longitude: -97.7431,
  bestScore: 200,
  scanCount: 1,
};

const salad: RestaurantSpot = {
  restaurantName: 'Salad Bar',
  city: 'New York',
  latitude: 40.758,
  longitude: -73.9855,
  bestScore: 30,
  scanCount: 1,
};

const unpinned: RestaurantSpot = {
  restaurantName: 'Gallery Grill',
  city: 'Austin',
  latitude: null,
  longitude: null,
  bestScore: 80,
  scanCount: 1,
};

describe('restaurant spots', () => {
  it('keeps a missing coordinate empty and accepts numeric strings', () => {
    expect(coordinate(null)).toBeNull();
    expect(coordinate('')).toBeNull();
    expect(coordinate('30.2672')).toBeCloseTo(30.2672);
    expect(coordinate(0)).toBe(0);
  });

  it('maps a database row without turning a missing pin into the origin', () => {
    const spot = toRestaurantSpot({
      restaurant_name: 'Gallery Grill',
      location_city: null,
      location_lat: null,
      location_lng: null,
      best_score: '80.00',
      scan_count: '2',
    });
    expect(spot.city).toBe('');
    expect(spot.latitude).toBeNull();
    expect(spot.longitude).toBeNull();
    expect(spot.bestScore).toBe(80);
    expect(spot.scanCount).toBe(2);
  });

  it('filters to the profile city without regard to case and ranks by score', () => {
    const nearby = nearbyRestaurantSpots([salad, unpinned, taco], 'austin');
    expect(nearby.map((spot) => spot.restaurantName)).toEqual(['Taco Stand', 'Gallery Grill']);
  });

  it('shows every city when the profile city is blank', () => {
    const nearby = nearbyRestaurantSpots([salad, taco], '  ');
    expect(nearby.map((spot) => spot.restaurantName)).toEqual(['Taco Stand', 'Salad Bar']);
  });

  it('drops spots that have no coordinates from the pin list', () => {
    const pinned = pinnedRestaurantSpots([taco, unpinned]);
    expect(pinned).toEqual([taco]);
  });

  it('sums scans for one restaurant and keeps the best score', () => {
    const second = { ...taco, latitude: null, longitude: null, bestScore: 90, scanCount: 2 };
    expect(matchRestaurantCrowd([taco, second, salad], 'taco   stand', 'Austin')).toEqual({
      bestScore: 200,
      scanCount: 3,
      city: 'Austin',
    });
    expect(matchRestaurantCrowd([taco, salad], 'Taco Stand', 'New York')).toBeNull();
    expect(matchRestaurantCrowd([taco], 'taco  stand', 'austin')?.scanCount).toBe(1);
  });
});
