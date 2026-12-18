import { asNumber } from '@/lib/utils';

/** Placeholder written by createDraftReceipt before the diner names the meal. */
export const DRAFT_RESTAURANT_NAME = 'New Receipt';

/**
 * A receipt counts only after it is saved with a positive total.
 * Stats, badges, the leaderboard, and restaurant spots already use this rule.
 */
export function isUnfinishedDraft(receipt: {
  total?: number | string | null;
}): boolean {
  return !(asNumber(receipt.total) > 0);
}

/** The placeholder name is not a restaurant the diner typed. */
export function draftRestaurantInput(name: string | null | undefined): string {
  const trimmed = name?.trim() ?? '';
  if (trimmed === '' || trimmed === DRAFT_RESTAURANT_NAME) return '';
  return trimmed;
}

/** Zero amounts stay blank so the save form still requires a real number. */
export function draftAmountInput(value: number | string | null | undefined): string {
  const amount = asNumber(value);
  return amount > 0 ? String(amount) : '';
}
