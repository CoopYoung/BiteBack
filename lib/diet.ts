import type { DietaryPreferences } from '@/types';

export type { DietaryPreferences };

export const EMPTY_DIET: DietaryPreferences = {
  vegan: false,
  vegetarian: false,
  keto: false,
  allergies: [],
};

const ALLERGY_LIMIT = 12;
const ALLERGY_LENGTH = 24;

function allergyList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, ALLERGY_LENGTH);
    if (trimmed.length === 0 || names.includes(trimmed)) continue;
    names.push(trimmed);
    if (names.length === ALLERGY_LIMIT) break;
  }
  return names;
}

/** A missing or malformed value becomes the empty preference set. */
export function parseDiet(value: unknown): DietaryPreferences {
  if (!value || typeof value !== 'object') return { ...EMPTY_DIET, allergies: [] };
  const row = value as Record<string, unknown>;
  return {
    vegan: row.vegan === true,
    vegetarian: row.vegetarian === true,
    keto: row.keto === true,
    allergies: allergyList(row.allergies),
  };
}

export function dietFromText(
  flags: { vegan: boolean; vegetarian: boolean; keto: boolean },
  allergiesText: string,
): DietaryPreferences {
  return parseDiet({
    ...flags,
    allergies: allergiesText.split(','),
  });
}

/** Labels for the profile. An empty preference set returns an empty string. */
export function formatDiet(diet: DietaryPreferences): string {
  const labels = [
    diet.vegan ? 'Vegan' : null,
    diet.vegetarian ? 'Vegetarian' : null,
    diet.keto ? 'Keto' : null,
    ...diet.allergies.map((allergy) => `No ${allergy}`),
  ].filter((label): label is string => label != null);
  return labels.join(' · ');
}
