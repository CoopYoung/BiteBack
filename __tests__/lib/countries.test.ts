import {
  countryName,
  isCountryCode,
  normalizeCountryCode,
  searchCountries,
} from '@/lib/countries';

describe('country codes', () => {
  it('normalizes ISO 3166-1 alpha-2 and rejects other values', () => {
    expect(normalizeCountryCode(' us ')).toBe('US');
    expect(normalizeCountryCode('USA')).toBeNull();
    expect(normalizeCountryCode('')).toBeNull();
    expect(isCountryCode('ca')).toBe(true);
    expect(isCountryCode('1A')).toBe(false);
  });

  it('searches common countries by name or code', () => {
    expect(searchCountries('').some((row) => row.code === 'US')).toBe(true);
    expect(searchCountries('united k').map((row) => row.code)).toEqual(['GB']);
    expect(searchCountries('mx').map((row) => row.code)).toEqual(['MX']);
    expect(countryName('US')).toBe('United States');
    expect(countryName('ZZ')).toBe('ZZ');
  });
});
