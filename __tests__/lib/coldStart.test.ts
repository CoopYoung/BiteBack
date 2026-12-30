import {
  CITY_GO_AVOID_MIN_DINERS,
  CITY_GO_AVOID_MIN_SAMPLES,
  canShowCrowdPrice,
  canShowCrowdScore,
  cityInviteDeepLink,
  cityInviteText,
  cityIsSparse,
  cityProgressCopy,
  cityProgressFromCounts,
  isFirstScanInCity,
  rankFallbackCities,
  remainingToward,
} from '@/lib/coldStart';

describe('cold start thresholds', () => {
  it('needs 5 backed scans and 2 diners before Go/Avoid unlock', () => {
    expect(CITY_GO_AVOID_MIN_SAMPLES).toBe(5);
    expect(CITY_GO_AVOID_MIN_DINERS).toBe(2);
    expect(remainingToward(1, 5)).toBe(4);
    expect(remainingToward(5, 5)).toBe(0);
    expect(cityIsSparse({ scanCount: 1, backedScanCount: 1, dinerCount: 1 })).toBe(true);
    expect(
      cityIsSparse({
        scanCount: 6,
        backedScanCount: 6,
        dinerCount: 2,
        goAvoidUnlocked: true,
      }),
    ).toBe(false);
  });

  it('does not treat unbacked scans as unlock credit', () => {
    const progress = cityProgressFromCounts({
      city: 'Boise',
      scanCount: 5,
      backedScanCount: 2,
      unbackedScanCount: 3,
      dinerCount: 2,
    });
    expect(progress.scansNeeded).toBe(3);
    expect(progress.goAvoidUnlocked).toBe(false);
    expect(progress.sparse).toBe(true);
    expect(cityProgressCopy(progress).body).toContain('2 of those scans are backed');
  });

  it('ranks fallback cities by data volume and skips the current city', () => {
    expect(
      rankFallbackCities(
        [
          { city: 'Boise', cityKey: 'boise', scanCount: 1, dinerCount: 1 },
          { city: 'Austin', cityKey: 'austin', scanCount: 20, dinerCount: 6 },
          { city: 'Chicago', cityKey: 'chicago', scanCount: 12, dinerCount: 3 },
        ],
        'Boise',
      ).map((row) => row.city),
    ).toEqual(['Austin', 'Chicago']);
  });

  it('hides crowd prices and scores below the existing sample floors', () => {
    expect(canShowCrowdPrice(1)).toBe(false);
    expect(canShowCrowdPrice(2)).toBe(true);
    expect(canShowCrowdScore(4, 'low')).toBe(false);
    expect(canShowCrowdScore(5, 'med')).toBe(true);
  });

  it('builds a biteback invite link and detects a first city scan', () => {
    expect(cityInviteDeepLink('Boise')).toBe('biteback://discover?city=Boise');
    expect(cityInviteText('Boise')).toContain('biteback://discover?city=Boise');
    expect(
      isFirstScanInCity(
        [{ id: 'r1', location_city: 'Boise', total: 12 }],
        'Boise',
        'r1',
      ),
    ).toBe(true);
    expect(
      isFirstScanInCity(
        [
          { id: 'r1', location_city: 'Boise', total: 12 },
          { id: 'r2', location_city: 'Boise', total: 9 },
        ],
        'Boise',
        'r2',
      ),
    ).toBe(false);
  });
});
