import {
  DEMO_USER_ID,
  demoFetchCityProgress,
  demoFetchDiscoverCities,
  demoListEditorPicks,
  demoSignIn,
} from '@/lib/demo';

describe('demo sparse city', () => {
  beforeEach(() => {
    demoSignIn('ada@sample.test');
  });

  it('keeps Boise below Discover unlock and lists editor picks', () => {
    const cities = demoFetchDiscoverCities().map((row) => row.city);
    expect(cities).toEqual(expect.arrayContaining(['Austin', 'Boise', 'Chicago']));
    const progress = demoFetchCityProgress('Boise');
    expect(progress.sparse).toBe(true);
    expect(progress.goAvoidUnlocked).toBe(false);
    expect(progress.scanCount).toBeGreaterThan(0);
    expect(progress.dinerCount).toBe(1);
    expect(progress.editorPicks[0]?.restaurantName).toBe('Local Table (sample)');
    expect(progress.fallbackCities.map((row) => row.city)).toEqual(
      expect.arrayContaining(['Austin', 'Chicago']),
    );
    expect(demoListEditorPicks('Boise')).toHaveLength(1);
    expect(demoFetchCityProgress('Austin').sparse).toBe(false);
    expect(demoFetchCityProgress('Austin').editorPicks).toEqual([]);
    expect(DEMO_USER_ID).toBe('demo-user');
  });
});
