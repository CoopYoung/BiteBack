import { crowdPicks } from '@/lib/recommendations';
import type { RestaurantSpot } from '@/lib/restaurants';

function spot(name: string, city: string, bestScore: number): RestaurantSpot {
  return { restaurantName: name, city, latitude: null, longitude: null, bestScore, scanCount: 1 };
}

describe('crowd picks', () => {
  const spots = [
    spot('Taco Bell', 'Austin', 80),
    spot('Curry House', 'Austin', 200),
    spot('Pizza Place', 'Austin', 40),
    spot('Noodle Bar', 'Austin', 160),
    spot('Other City Grill', 'Chicago', 300),
  ];

  it('ranks the city, skips scanned restaurants, and respects the limit', () => {
    expect(crowdPicks(spots, 'Austin', ['taco bell'], 3).map((row) => row.restaurantName)).toEqual([
      'Curry House',
      'Noodle Bar',
      'Pizza Place',
    ]);
    expect(crowdPicks(spots, 'Austin', [], 1).map((row) => row.restaurantName)).toEqual(['Curry House']);
  });

  it('keeps one row when the same restaurant has two spots', () => {
    const doubled = [...spots, spot('Curry House', 'Austin', 180)];
    expect(crowdPicks(doubled, 'Austin', [], 3).map((row) => row.restaurantName)).toEqual([
      'Curry House',
      'Noodle Bar',
      'Taco Bell',
    ]);
  });

  it('treats name variants and city case as the same restaurant', () => {
    const variants = [
      spot('CHIPOTLE  Mexican Grill', 'austin', 90),
      spot('Chipotle Mexican Grill', 'Austin', 120),
      spot('Curry House', 'Austin', 200),
    ];
    expect(crowdPicks(variants, 'AUSTIN', ['chipotle mexican grill'], 3).map((row) => row.restaurantName)).toEqual([
      'Curry House',
    ]);
  });
});
