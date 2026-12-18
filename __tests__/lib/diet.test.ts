import { dietFromText, formatDiet, parseDiet } from '@/lib/diet';

describe('dietary preferences', () => {
  it('turns a missing value into an empty set', () => {
    expect(parseDiet(null)).toEqual({
      vegan: false,
      vegetarian: false,
      keto: false,
      allergies: [],
    });
    expect(formatDiet(parseDiet(undefined))).toBe('');
  });

  it('keeps the flags and unique trimmed allergies', () => {
    const diet = dietFromText(
      { vegan: false, vegetarian: true, keto: false },
      ' peanuts, peanuts, shellfish ',
    );
    expect(diet).toEqual({
      vegan: false,
      vegetarian: true,
      keto: false,
      allergies: ['peanuts', 'shellfish'],
    });
    expect(formatDiet(diet)).toBe('Vegetarian · No peanuts · No shellfish');
  });

  it('drops allergies that are not text', () => {
    expect(parseDiet({ vegan: 'yes', allergies: [1, 'soy'] })).toEqual({
      vegan: false,
      vegetarian: false,
      keto: false,
      allergies: ['soy'],
    });
  });
});
