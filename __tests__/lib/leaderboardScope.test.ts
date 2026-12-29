import {
  clampLeaderboardPage,
  defaultLeaderboardScope,
  dinerMatchesScope,
  inUtcWeek,
  rankByScoreThenId,
  restaurantMatchesScope,
  restaurantQualifies,
} from '@/lib/leaderboardScope';

describe('leaderboard scope', () => {
  it('defaults to the diner city, then country, then global', () => {
    expect(defaultLeaderboardScope({ city: 'Austin', country: 'US' })).toBe('city');
    expect(defaultLeaderboardScope({ country: 'US' })).toBe('country');
    expect(defaultLeaderboardScope({})).toBe('global');
  });

  it('matches diner and restaurant scopes', () => {
    const viewer = { city: 'Austin', country: 'US' };
    expect(dinerMatchesScope({ city: 'Austin', country: 'CA' }, 'city', viewer)).toBe(true);
    expect(dinerMatchesScope({ city: 'Chicago', country: 'US' }, 'city', viewer)).toBe(false);
    expect(dinerMatchesScope({ city: 'Chicago', country: 'us' }, 'country', viewer)).toBe(true);
    expect(dinerMatchesScope({ city: 'Austin', country: 'CA' }, 'country', viewer)).toBe(false);
    expect(restaurantMatchesScope({ city: 'austin', cityKey: 'austin', country: 'US' }, 'city', viewer)).toBe(true);
    expect(restaurantMatchesScope({ city: 'Chicago', country: 'US' }, 'country', viewer)).toBe(true);
    expect(restaurantMatchesScope({ city: 'Austin', country: 'CA' }, 'country', viewer)).toBe(false);
  });

  it('ranks by score then id and keeps restaurant sample floors', () => {
    expect(
      rankByScoreThenId([
        { id: 'b', score: 10 },
        { id: 'a', score: 10 },
        { id: 'c', score: 20 },
      ]).map((row) => row.id),
    ).toEqual(['c', 'a', 'b']);
    expect(restaurantQualifies(4, 'low')).toBe(false);
    expect(restaurantQualifies(5, 'med')).toBe(true);
    expect(restaurantQualifies(15, 'high')).toBe(true);
    expect(clampLeaderboardPage(0, -4)).toEqual({ limit: 1, offset: 0 });
    expect(clampLeaderboardPage(500, 20000)).toEqual({ limit: 100, offset: 10000 });
  });

  it('treats weekly as the UTC Monday week', () => {
    const wednesday = new Date('2026-12-30T12:00:00.000Z');
    expect(inUtcWeek('2026-12-28T00:00:00.000Z', wednesday)).toBe(true);
    expect(inUtcWeek('2026-12-27T23:59:59.000Z', wednesday)).toBe(false);
  });
});
