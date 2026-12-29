/** Receipt-backed ratings count fully. Unbacked manual receipts count half. */
export const BITTER_BACKED_WEIGHT = 1;
export const BITTER_UNBACKED_WEIGHT = 0.5;

/** Accounts under 24 hours old, or with fewer than 2 scored receipts, count less. */
export const BITTER_NEW_ACCOUNT_WEIGHT = 0.4;
export const BITTER_NEW_ACCOUNT_HOURS = 24;
export const BITTER_NEW_ACCOUNT_MIN_RECEIPTS = 2;

/** One diner can contribute at most this many receipts or ratings to one restaurant score. */
export const BITTER_USER_RECEIPT_CAP = 4;
export const BITTER_USER_RATING_CAP = 4;

export const SCORE_BURST_WINDOW_HOURS = 2;
export const SCORE_BURST_MIN_RATINGS = 6;

export interface BitterWeightReceipt {
  imageUrl?: string | null;
  imageHash?: string | null;
  receiptDate?: string | null;
  total: number;
}

export interface BitterWeightAccount {
  createdAt: string;
  scoredReceiptCount: number;
  nowMs?: number;
}

export function isReceiptBacked(receipt: BitterWeightReceipt): boolean {
  const imageUrl = receipt.imageUrl?.trim() ?? '';
  const imageHash = receipt.imageHash?.trim() ?? '';
  if (imageUrl || imageHash) return true;
  return Boolean(receipt.receiptDate) && receipt.total > 0;
}

export function isNewScoreAccount(account: BitterWeightAccount): boolean {
  const created = Date.parse(account.createdAt);
  const now = account.nowMs ?? Date.now();
  if (Number.isFinite(created) && now - created < BITTER_NEW_ACCOUNT_HOURS * 60 * 60 * 1000) {
    return true;
  }
  return account.scoredReceiptCount < BITTER_NEW_ACCOUNT_MIN_RECEIPTS;
}

export function bitterReceiptWeight(
  receipt: BitterWeightReceipt,
  account: BitterWeightAccount,
): number {
  const backing = isReceiptBacked(receipt) ? BITTER_BACKED_WEIGHT : BITTER_UNBACKED_WEIGHT;
  const age = isNewScoreAccount(account) ? BITTER_NEW_ACCOUNT_WEIGHT : 1;
  return backing * age;
}
