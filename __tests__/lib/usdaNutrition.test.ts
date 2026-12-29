import {
  caloriesFromFood,
  matchFromUsdaFood,
  normalizeNutritionName,
  pickUsdaFood,
  usdaSearchUrl,
} from '@/lib/usdaNutrition';

const friesFndds = {
  fdcId: 1,
  description: 'Potato, french fries, from fresh',
  dataType: 'Survey (FNDDS)',
  foodNutrients: [{ nutrientName: 'Energy', nutrientNumber: '208', unitName: 'KCAL', value: 312 }],
};

const friesBranded = {
  fdcId: 2,
  description: 'FAST FRIES',
  dataType: 'Branded',
  foodNutrients: [{ nutrientName: 'Energy', nutrientNumber: '208', unitName: 'KCAL', value: 400 }],
};

const friesLegacy = {
  fdcId: 3,
  description: 'Fast foods, potato, french fried',
  dataType: 'SR Legacy',
  foodNutrients: [{ nutrientNumber: '208', unitName: 'KCAL', value: 323.4 }],
};

describe('USDA nutrition mapping', () => {
  it('normalizes item names for the cache key', () => {
    expect(normalizeNutritionName('  Chicken   Taco ')).toBe('chicken taco');
  });

  it('reads kcal from Energy nutrient 208', () => {
    expect(caloriesFromFood(friesLegacy)).toBe(323);
  });

  it('prefers Survey and SR Legacy over Branded', () => {
    expect(pickUsdaFood('french fries', [friesBranded, friesLegacy, friesFndds])?.fdcId).toBe(1);
  });

  it('falls back to Branded when generic rows have no calories', () => {
    expect(
      pickUsdaFood('fast fries', [
        { fdcId: 9, description: 'Unknown', dataType: 'Survey (FNDDS)', foodNutrients: [] },
        friesBranded,
      ])?.fdcId,
    ).toBe(2);
  });

  it('returns an estimated match with fdcId and confidence', () => {
    expect(matchFromUsdaFood('french fries', friesFndds)).toEqual(
      expect.objectContaining({
        calories: 312,
        fdcId: 1,
        estimated: true,
        description: 'Potato, french fries, from fresh',
      }),
    );
  });

  it('asks USDA for Survey, SR Legacy, and Branded', () => {
    const url = usdaSearchUrl('DEMO_KEY', 'taco');
    expect(url).toContain('api.nal.usda.gov/fdc/v1/foods/search');
    expect(url).toContain('DEMO_KEY');
    expect(decodeURIComponent(url.replace(/\+/g, ' '))).toContain('Survey (FNDDS)');
  });
});
