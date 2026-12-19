/** Free diners see this many crowd picks. Premium sees more. */
export const FREE_PICK_LIMIT = 3;
export const PREMIUM_PICK_LIMIT = 10;

export function recommendationLimit(isPremium: boolean): number {
  return isPremium ? PREMIUM_PICK_LIMIT : FREE_PICK_LIMIT;
}

export function planLabel(isPremium: boolean): string {
  return isPremium ? 'Premium' : 'Free plan';
}
