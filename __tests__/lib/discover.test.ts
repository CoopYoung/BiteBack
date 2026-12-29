import {
  DISCOVER_AVOID_MIN_SAMPLES,
  DISCOVER_GO_NOW_MIN_SAMPLES,
  DISCOVER_GO_NOW_MIN_SCORE,
  DISCOVER_HIDDEN_GEM_MAX_REVIEWS,
  DISCOVER_HIDDEN_GEM_MAX_SAMPLES,
  DISCOVER_HIDDEN_GEM_MIN_SAMPLES,
  DISCOVER_SLIPPING_LOOKBACK_WEEKS,
  DISCOVER_SLIPPING_MIN_DROP,
  buildDiscoverLists,
  classifyDiscoverList,
  discoverShareText,
  isAvoid,
  isGoNow,
  isHiddenGem,
  isSlipping,
  normalizeDiscoverSearch,
  shiftUtcWeek,
  slippingDrop,
  sparklineFromSnapshots,
  sparklineWeekStarts,
  utcWeekStart,
  type BitterWeekSnapshot,
} from '@/lib/discover';
import type { BitterScore } from '@/lib/bitterScale';

function score(partial: Partial<BitterScore> & Pick<BitterScore, 'restaurantKey' | 'score'>): BitterScore {
  return {
    cityKey: 'austin',
    restaurantName: partial.restaurantKey,
    city: 'Austin',
    itemKey: null,
    rawScore: partial.score,
    band: partial.score >= 80 ? 'sweet' : partial.score >= 60 ? 'solid' : partial.score >= 40 ? 'meh' : 'bitter',
    bandLabel: '',
    confidence: (partial.sampleCount ?? 0) >= 15 ? 'high' : (partial.sampleCount ?? 0) >= 5 ? 'med' : 'low',
    sampleCount: 1,
    components: {
      value: null,
      taste: null,
      quality: null,
      portion: null,
      wouldOrderAgain: null,
      consistency: null,
    },
    ...partial,
  };
}

describe('Discover classification', () => {
  it('puts a high score with medium confidence on Go now', () => {
    expect(
      isGoNow({
        score: DISCOVER_GO_NOW_MIN_SCORE,
        confidence: 'med',
        sampleCount: DISCOVER_GO_NOW_MIN_SAMPLES,
        reviewCount: 2,
      }),
    ).toBe(true);
    expect(
      isGoNow({
        score: DISCOVER_GO_NOW_MIN_SCORE - 0.1,
        confidence: 'high',
        sampleCount: 20,
        reviewCount: 2,
      }),
    ).toBe(false);
    expect(
      isGoNow({
        score: 90,
        confidence: 'low',
        sampleCount: 4,
        reviewCount: 2,
      }),
    ).toBe(false);
  });

  it('flags hidden gems with a high score and low volume', () => {
    expect(
      isHiddenGem({
        score: 80,
        confidence: 'low',
        sampleCount: DISCOVER_HIDDEN_GEM_MIN_SAMPLES,
        reviewCount: 0,
      }),
    ).toBe(true);
    expect(
      isHiddenGem({
        score: 80,
        confidence: 'high',
        sampleCount: DISCOVER_HIDDEN_GEM_MAX_SAMPLES + 3,
        reviewCount: DISCOVER_HIDDEN_GEM_MAX_REVIEWS,
      }),
    ).toBe(false);
    expect(
      isHiddenGem({
        score: 80,
        confidence: 'high',
        sampleCount: DISCOVER_HIDDEN_GEM_MAX_SAMPLES + 3,
        reviewCount: DISCOVER_HIDDEN_GEM_MAX_REVIEWS + 1,
      }),
    ).toBe(false);
    expect(
      isHiddenGem({
        score: 80,
        confidence: 'low',
        sampleCount: DISCOVER_HIDDEN_GEM_MIN_SAMPLES - 1,
        reviewCount: 0,
      }),
    ).toBe(false);
  });

  it('measures slipping as a drop versus four weeks ago', () => {
    expect(DISCOVER_SLIPPING_LOOKBACK_WEEKS).toBe(4);
    expect(
      slippingDrop({
        score: 60,
        confidence: 'med',
        sampleCount: 6,
        reviewCount: 2,
        scoreFourWeeksAgo: 60 + DISCOVER_SLIPPING_MIN_DROP,
      }),
    ).toBe(DISCOVER_SLIPPING_MIN_DROP);
    expect(
      isSlipping({
        score: 70,
        confidence: 'med',
        sampleCount: 6,
        reviewCount: 2,
        scoreFourWeeksAgo: 70,
      }),
    ).toBe(false);
    expect(
      isSlipping({
        score: 50,
        confidence: 'low',
        sampleCount: 3,
        reviewCount: 2,
        scoreFourWeeksAgo: 80,
      }),
    ).toBe(false);
  });

  it('avoids a Bitter band only with medium or high confidence', () => {
    expect(
      isAvoid({
        score: 30,
        confidence: 'med',
        sampleCount: DISCOVER_AVOID_MIN_SAMPLES,
        reviewCount: 1,
        band: 'bitter',
      }),
    ).toBe(true);
    expect(
      isAvoid({
        score: 30,
        confidence: 'low',
        sampleCount: 2,
        reviewCount: 1,
        band: 'bitter',
      }),
    ).toBe(false);
    expect(
      classifyDiscoverList('avoid', {
        score: 70,
        confidence: 'high',
        sampleCount: 20,
        reviewCount: 1,
        band: 'solid',
      }),
    ).toBe(false);
  });
});

describe('Discover weeks and lists', () => {
  it('uses Monday UTC as the week start', () => {
    expect(utcWeekStart(new Date('2026-12-29T15:00:00.000Z'))).toBe('2026-12-28');
    expect(utcWeekStart(new Date('2026-12-28T00:00:00.000Z'))).toBe('2026-12-28');
    expect(shiftUtcWeek('2026-12-28', -4)).toBe('2026-11-30');
    expect(sparklineWeekStarts(8, new Date('2026-12-29T00:00:00.000Z'))).toHaveLength(8);
  });

  it('builds an 8-week sparkline with gaps for missing weeks', () => {
    const at = new Date('2026-12-29T00:00:00.000Z');
    const weeks = sparklineWeekStarts(8, at);
    const snapshots: BitterWeekSnapshot[] = [
      {
        restaurantKey: 'taco stand',
        cityKey: 'austin',
        weekStart: weeks[7] ?? '',
        score: 80,
        band: 'sweet',
        sampleCount: 8,
      },
    ];
    const spark = sparklineFromSnapshots(snapshots, 'taco stand', 'austin', at);
    expect(spark).toHaveLength(8);
    expect(spark[7]).toBe(80);
    expect(spark[0]).toBeNull();
  });

  it('classifies city lists from current scores and weekly history', () => {
    const at = new Date('2026-12-29T00:00:00.000Z');
    const lookback = shiftUtcWeek(utcWeekStart(at), -4);
    const scores = [
      score({ restaurantKey: 'crowd kitchen', restaurantName: 'Crowd Kitchen', score: 88, sampleCount: 8, confidence: 'med' }),
      score({ restaurantKey: 'quiet gem', restaurantName: 'Quiet Gem', score: 84, sampleCount: 3, confidence: 'low' }),
      score({ restaurantKey: 'fading tacos', restaurantName: 'Fading Tacos', score: 50, sampleCount: 6, confidence: 'med' }),
      score({ restaurantKey: 'grease trap', restaurantName: 'Grease Trap', score: 22, sampleCount: 6, confidence: 'med', band: 'bitter' }),
      score({ restaurantKey: 'other city', restaurantName: 'Other', cityKey: 'chicago', city: 'Chicago', score: 90, sampleCount: 8, confidence: 'med' }),
    ];
    const lists = buildDiscoverLists(scores, {
      city: 'Austin',
      reviewCounts: new Map([
        ['crowd kitchen|austin', 6],
        ['quiet gem|austin', 1],
      ]),
      snapshots: [
        {
          restaurantKey: 'fading tacos',
          cityKey: 'austin',
          weekStart: lookback,
          score: 78,
          band: 'solid',
          sampleCount: 6,
        },
      ],
      at,
    });
    expect(lists.go_now.map((row) => row.restaurantKey)).toEqual(['crowd kitchen']);
    expect(lists.hidden_gems.map((row) => row.restaurantKey)).toEqual(['quiet gem']);
    expect(lists.slipping[0]?.restaurantKey).toBe('fading tacos');
    expect(lists.slipping[0]?.scoreDelta).toBe(28);
    expect(lists.avoid.map((row) => row.restaurantKey)).toEqual(['grease trap']);
  });

  it('preserves literal search characters and writes share text', () => {
    expect(normalizeDiscoverSearch('  Taco%_\\  ')).toBe('Taco%_\\');
    expect(
      discoverShareText('Austin', [
        {
          restaurantKey: 'crowd kitchen',
          cityKey: 'austin',
          restaurantName: 'Crowd Kitchen',
          city: 'Austin',
          score: 88,
          band: 'sweet',
          confidence: 'med',
          sampleCount: 8,
          reviewCount: 2,
          scoreDelta: null,
          sparkline: [],
        },
      ]),
    ).toContain('1. Crowd Kitchen — 88');
  });
});
