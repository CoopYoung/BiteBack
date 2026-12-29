import type { ValidatedScan } from './scanSchema.ts';

export const SCAN_ARITHMETIC_TOLERANCE = 0.05;

export type ScanConsistencyFlag = 'consistent' | 'inconsistent' | 'unknown';

export interface ScanConsistency {
  flag: ScanConsistencyFlag;
  itemsTotal: number;
  subtotalDelta: number | null;
  totalDelta: number | null;
  score: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function scanLineTotal(item: { price: number; quantity: number; unitPrice?: number }): number {
  if (Number.isFinite(item.price)) return roundMoney(item.price);
  const unit = item.unitPrice ?? 0;
  const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1;
  return roundMoney(unit * qty);
}

export function sumScanLineTotals(items: Array<{ price: number; quantity: number; unitPrice?: number }>): number {
  return roundMoney(items.reduce((sum, item) => sum + scanLineTotal(item), 0));
}

/**
 * Line totals should match the printed subtotal, and subtotal + tax + tip
 * should match the printed total. Missing printed figures stay unknown
 * instead of being treated as a mismatch.
 */
export function checkScanConsistency(receipt: ValidatedScan): ScanConsistency {
  const itemsTotal = sumScanLineTotals(receipt.items);
  const tax = receipt.tax ?? 0;
  const tip = receipt.tip ?? 0;
  const subtotal = receipt.subtotal;
  const total = receipt.total;

  const subtotalDelta =
    subtotal != null && receipt.items.length > 0 ? roundMoney(Math.abs(itemsTotal - subtotal)) : null;
  const expectedTotal =
    subtotal != null ? roundMoney(subtotal + tax + tip) : receipt.items.length > 0 ? roundMoney(itemsTotal + tax + tip) : null;
  const totalDelta = total != null && expectedTotal != null ? roundMoney(Math.abs(expectedTotal - total)) : null;

  const subtotalOk = subtotalDelta == null || subtotalDelta <= SCAN_ARITHMETIC_TOLERANCE;
  const totalOk = totalDelta == null || totalDelta <= SCAN_ARITHMETIC_TOLERANCE;
  const measured = subtotalDelta != null || totalDelta != null;
  const flag: ScanConsistencyFlag = !measured ? 'unknown' : subtotalOk && totalOk ? 'consistent' : 'inconsistent';
  const score = (subtotalDelta ?? 0) + (totalDelta ?? 0);

  return { flag, itemsTotal, subtotalDelta, totalDelta, score };
}

export function pickBetterScan<T extends { consistency: ScanConsistency }>(first: T, second: T): T {
  if (second.consistency.flag === 'consistent' && first.consistency.flag !== 'consistent') return second;
  if (first.consistency.flag === 'consistent' && second.consistency.flag !== 'consistent') return first;
  if (second.consistency.score < first.consistency.score) return second;
  return first;
}
