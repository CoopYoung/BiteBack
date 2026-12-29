import { COLORS } from '@/constants/colors';
import {
  BITTER_CITY_SPARSE_MIN,
  BITTER_CONFIDENCE_HIGH_MIN,
  BITTER_CONFIDENCE_MED_MIN,
  BITTER_PRIOR_WEIGHT,
  bitterAccessibilityLabel,
  bitterBand,
  bitterBandColor,
  bitterBandLabel,
  bitterConfidence,
  cityPriorMean,
  computeRawBitterScore,
  consistencyScore,
  finalizeBitterScore,
  percentileWithinCity,
  renormalizeBitterScore,
  scaleRatingToHundred,
  shrinkTowardMean,
} from '@/lib/bitterScale';

describe('Bitter Scale math', () => {
  it('scales 1–5 ratings onto 0–100', () => {
    expect(scaleRatingToHundred(1)).toBe(0);
    expect(scaleRatingToHundred(3)).toBe(50);
    expect(scaleRatingToHundred(5)).toBe(100);
    expect(scaleRatingToHundred(null)).toBeNull();
  });

  it('ranks calories per dollar as a city percentile', () => {
    expect(percentileWithinCity(100, [100])).toBe(50);
    expect(percentileWithinCity(10, [10, 20, 30])).toBe(0);
    expect(percentileWithinCity(30, [10, 20, 30])).toBe(100);
    expect(percentileWithinCity(20, [10, 20, 30])).toBe(50);
  });

  it('re-normalizes weights when a component has no data', () => {
    expect(
      renormalizeBitterScore({
        value: 100,
        taste: 0,
        quality: null,
        portion: null,
        wouldOrderAgain: null,
        consistency: null,
      }),
    ).toBe((100 * 30 + 0 * 25) / 55);
    expect(
      renormalizeBitterScore({
        value: null,
        taste: null,
        quality: null,
        portion: null,
        wouldOrderAgain: null,
        consistency: null,
      }),
    ).toBeNull();
  });

  it('uses the published weights when every component is present', () => {
    expect(
      renormalizeBitterScore({
        value: 100,
        taste: 100,
        quality: 100,
        portion: 100,
        wouldOrderAgain: 100,
        consistency: 100,
      }),
    ).toBe(100);
    expect(
      renormalizeBitterScore({
        value: 80,
        taste: 60,
        quality: 40,
        portion: 20,
        wouldOrderAgain: 10,
        consistency: 0,
      }),
    ).toBe((80 * 30 + 60 * 25 + 40 * 20 + 20 * 10 + 10 * 10 + 0 * 5) / 100);
  });

  it('scores consistency higher when value and taste stay tight', () => {
    expect(consistencyScore([50], [50])).toBeGreaterThan(consistencyScore([10, 90], [0, 100]) ?? 0);
    expect(consistencyScore([40], [])).toBeNull();
  });

  it('shrinks a small sample toward the prior mean', () => {
    expect(shrinkTowardMean(100, 0, 40, BITTER_PRIOR_WEIGHT)).toBe(40);
    expect(shrinkTowardMean(100, 8, 40, 8)).toBe(70);
    expect(shrinkTowardMean(90, 1000, 40, 8)).toBeGreaterThan(89);
  });

  it('falls back to the global mean when the city is sparse', () => {
    expect(BITTER_CITY_SPARSE_MIN).toBe(5);
    expect(cityPriorMean([10, 20], [40, 50, 60])).toBe(50);
    expect(cityPriorMean([10, 20, 30, 40, 50], [90])).toBe(30);
  });

  it('maps sample counts onto low, med, and high confidence', () => {
    expect(bitterConfidence(BITTER_CONFIDENCE_MED_MIN - 1)).toBe('low');
    expect(bitterConfidence(BITTER_CONFIDENCE_MED_MIN)).toBe('med');
    expect(bitterConfidence(BITTER_CONFIDENCE_HIGH_MIN)).toBe('high');
  });

  it('assigns bands and colors from one helper', () => {
    expect(bitterBand(80)).toBe('sweet');
    expect(bitterBandLabel(80)).toBe('Sweet deal');
    expect(bitterBandColor(80)).toBe(COLORS.bitterSweet);
    expect(bitterBand(79)).toBe('solid');
    expect(bitterBandLabel(60)).toBe('Solid');
    expect(bitterBandColor(60)).toBe(COLORS.bitterSolid);
    expect(bitterBand(59)).toBe('meh');
    expect(bitterBandLabel(40)).toBe('Meh');
    expect(bitterBandColor(40)).toBe(COLORS.bitterMeh);
    expect(bitterBand(39)).toBe('bitter');
    expect(bitterBandLabel(39)).toBe('Bitter - avoid');
    expect(bitterBandColor(39)).toBe(COLORS.bitterAvoid);
  });

  it('builds a shrunk score from ratings and a city percentile', () => {
    const raw = computeRawBitterScore({
      restaurantKey: 'taco stand',
      cityKey: 'austin',
      restaurantName: 'Taco Stand',
      city: 'Austin',
      valuePercentile: 100,
      avgTaste: 5,
      avgQuality: 5,
      avgPortion: 5,
      wouldOrderAgainPct: 100,
      valueSamples: [100, 100],
      tasteSamples: [100, 100],
      sampleCount: 2,
    });
    expect(raw?.rawScore).toBe(100);
    const finished = finalizeBitterScore(
      {
        restaurantKey: 'taco stand',
        cityKey: 'austin',
        restaurantName: 'Taco Stand',
        city: 'Austin',
        valuePercentile: 100,
        avgTaste: 5,
        avgQuality: 5,
        avgPortion: 5,
        wouldOrderAgainPct: 100,
        valueSamples: [100, 100],
        tasteSamples: [100, 100],
        sampleCount: 2,
      },
      raw?.rawScore ?? 0,
      raw?.components ?? {
        value: 100,
        taste: 100,
        quality: 100,
        portion: 100,
        wouldOrderAgain: 100,
        consistency: 100,
      },
      50,
    );
    expect(finished.score).toBe(60);
    expect(finished.bandLabel).toBe('Solid');
    expect(finished.confidence).toBe('low');
  });

  it('describes the score without relying on the Bitter Scale name', () => {
    expect(
      bitterAccessibilityLabel({
        restaurantKey: 'taco stand',
        cityKey: 'austin',
        restaurantName: 'Taco Stand',
        city: 'Austin',
        itemKey: null,
        score: 73,
        rawScore: 73,
        band: 'solid',
        bandLabel: 'Solid',
        confidence: 'med',
        sampleCount: 8,
        components: {
          value: 70,
          taste: 70,
          quality: 70,
          portion: 70,
          wouldOrderAgain: 70,
          consistency: 70,
        },
      }),
    ).toBe('Score 73 out of 100, Solid, Medium confidence');
  });
});
