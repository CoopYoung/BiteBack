/** ISO 3166-1 alpha-2 helpers and a searchable common-country list. */

export const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;

export interface CountryOption {
  code: string;
  name: string;
}

/** Common diner countries shown before search. Codes are ISO 3166-1 alpha-2. */
export const COMMON_COUNTRIES: CountryOption[] = [
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'MX', name: 'Mexico' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'AU', name: 'Australia' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'IE', name: 'Ireland' },
  { code: 'IN', name: 'India' },
  { code: 'DE', name: 'Germany' },
  { code: 'FR', name: 'France' },
  { code: 'ES', name: 'Spain' },
  { code: 'IT', name: 'Italy' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'SE', name: 'Sweden' },
  { code: 'NO', name: 'Norway' },
  { code: 'DK', name: 'Denmark' },
  { code: 'FI', name: 'Finland' },
  { code: 'PL', name: 'Poland' },
  { code: 'BR', name: 'Brazil' },
  { code: 'AR', name: 'Argentina' },
  { code: 'CL', name: 'Chile' },
  { code: 'CO', name: 'Colombia' },
  { code: 'JP', name: 'Japan' },
  { code: 'KR', name: 'South Korea' },
  { code: 'CN', name: 'China' },
  { code: 'SG', name: 'Singapore' },
  { code: 'PH', name: 'Philippines' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'KE', name: 'Kenya' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'IL', name: 'Israel' },
  { code: 'TR', name: 'Turkey' },
  { code: 'PT', name: 'Portugal' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'AT', name: 'Austria' },
  { code: 'BE', name: 'Belgium' },
  { code: 'CZ', name: 'Czechia' },
  { code: 'GR', name: 'Greece' },
];

const COUNTRY_BY_CODE = new Map(COMMON_COUNTRIES.map((row) => [row.code, row]));

/** Uppercase a two-letter code. Blank or invalid values become null. */
export function normalizeCountryCode(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim().toUpperCase();
  if (!trimmed) return null;
  return COUNTRY_CODE_PATTERN.test(trimmed) ? trimmed : null;
}

export function isCountryCode(value: string | null | undefined): boolean {
  return normalizeCountryCode(value) != null;
}

export function countryName(code: string | null | undefined): string {
  const normalized = normalizeCountryCode(code);
  if (!normalized) return '';
  return COUNTRY_BY_CODE.get(normalized)?.name ?? normalized;
}

/** Common list, or name/code matches when the diner types a search. */
export function searchCountries(query: string): CountryOption[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return COMMON_COUNTRIES;
  return COMMON_COUNTRIES.filter(
    (row) => row.code.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle),
  );
}
