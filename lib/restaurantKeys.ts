/**
 * One restaurant identity for reviews, favorites, map spots, crowd picks,
 * prices, and tags. Trim, lowercase, and collapse internal whitespace.
 */
export function restaurantKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * One city identity for map spots, crowd picks, and price lookups.
 * Same trim, lowercase, and collapsed-space rule as restaurant keys.
 * Leaderboard city matching stays exact and does not use this helper.
 */
export function cityKey(city: string | null | undefined): string {
  return (city ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}
