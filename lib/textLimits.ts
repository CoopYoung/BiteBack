/** Caps that match the CHECK constraints in 20261229130000_security_hardening.sql. */
export const USERNAME_MAX = 64;
export const DISPLAY_NAME_MAX = 64;
export const BIO_MAX = 280;
export const CITY_MAX = 80;
export const RESTAURANT_NAME_MAX = 80;
export const ITEM_NAME_MAX = 80;
export const CAPTION_MAX = 280;
export const AVATAR_URL_MAX = 500;

export function clipText(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function requireBoundedText(
  value: string,
  max: number,
  emptyMessage: string,
  longMessage: string,
): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(emptyMessage);
  if (trimmed.length > max) throw new Error(longMessage);
  return trimmed;
}
