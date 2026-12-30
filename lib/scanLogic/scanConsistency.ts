import type { ValidatedScan } from './scanSchema.ts';

export const SCAN_ARITHMETIC_TOLERANCE = 0.05;

export type ScanConsistencyFlag = 'consistent' | 'inconsistent' | 'unknown';

export interface ScanConsistency {
  flag: ScanConsistencyFlag;
  itemsTotal: number;
  subtotalDelta: number | null;
  totalDelta: number | null;
  score: number;
  retryRecommended: boolean;
  columnShift: boolean;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function near(left: number, right: number): boolean {
  return Math.abs(left - right) <= SCAN_ARITHMETIC_TOLERANCE;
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

function summaryAmounts(receipt: ValidatedScan): number[] {
  return [receipt.subtotal, receipt.tax, receipt.tip, receipt.total].filter(
    (value): value is number => value != null && value > 1,
  );
}

/** Line prices that equal later summary figures usually mean the price column slipped. */
export function detectColumnShift(receipt: ValidatedScan): boolean {
  const markers = summaryAmounts(receipt);
  if (markers.length === 0 || receipt.items.length === 0) return false;
  const hits = receipt.items.filter((item) => markers.some((marker) => near(item.price, marker)));
  return hits.length >= 2;
}

function itemsNet(receipt: ValidatedScan): number {
  const itemsTotal = sumScanLineTotals(receipt.items);
  const discount = receipt.discount ?? 0;
  return roundMoney(Math.max(0, itemsTotal - discount));
}

function matchesAny(value: number, candidates: Array<number | null>): boolean {
  return candidates.some((candidate) => candidate != null && near(value, candidate));
}

/**
 * Accept exclusive US tax, tax-inclusive VAT/GST, optional handwritten tips,
 * and surcharges that sit inside the printed subtotal. Still flag real misses
 * and price-column shifts.
 */
export function checkScanConsistency(receipt: ValidatedScan): ScanConsistency {
  const itemsTotal = sumScanLineTotals(receipt.items);
  const netItems = itemsNet(receipt);
  const tax = receipt.tax ?? 0;
  const tip = receipt.tip ?? 0;
  const subtotal = receipt.subtotal;
  const total = receipt.total;
  const columnShift = detectColumnShift(receipt);

  const subtotalCandidates = [subtotal, subtotal != null ? roundMoney(subtotal - tax) : null];
  const subtotalDelta =
    subtotal != null && receipt.items.length > 0
      ? roundMoney(Math.min(Math.abs(netItems - subtotal), Math.abs(itemsTotal - subtotal), Math.abs(netItems - (subtotal - tax))))
      : null;

  const totalCandidates: number[] = [];
  if (subtotal != null) {
    totalCandidates.push(roundMoney(subtotal + tax + tip));
    totalCandidates.push(roundMoney(subtotal + tax));
    totalCandidates.push(roundMoney(subtotal + tip));
    totalCandidates.push(subtotal);
  }
  if (receipt.items.length > 0) {
    totalCandidates.push(roundMoney(netItems + tax + tip));
    totalCandidates.push(roundMoney(netItems + tax));
    totalCandidates.push(roundMoney(netItems + tip));
    totalCandidates.push(netItems);
    totalCandidates.push(roundMoney(itemsTotal + tax + tip));
    totalCandidates.push(roundMoney(itemsTotal + tax));
    totalCandidates.push(itemsTotal);
  }

  const expectedTotal = totalCandidates[0] ?? null;
  const totalDelta =
    total != null && expectedTotal != null
      ? roundMoney(Math.min(...totalCandidates.map((candidate) => Math.abs(candidate - total))))
      : total != null && receipt.items.length > 0
        ? roundMoney(Math.abs(netItems - total))
        : null;

  const itemsMatchSubtotal =
    subtotal == null ||
    receipt.items.length === 0 ||
    matchesAny(netItems, subtotalCandidates) ||
    matchesAny(itemsTotal, [subtotal]) ||
    (receipt.taxIncluded && tax > 0 && near(netItems, roundMoney(subtotal - tax)));

  const totalOk = total == null || totalCandidates.length === 0 || matchesAny(total, totalCandidates);
  const measured = (subtotal != null && receipt.items.length > 0) || (total != null && totalCandidates.length > 0);
  const arithmeticOk = itemsMatchSubtotal && totalOk && !columnShift;
  const flag: ScanConsistencyFlag = !measured ? 'unknown' : arithmeticOk ? 'consistent' : 'inconsistent';
  const score = (subtotalDelta ?? 0) + (totalDelta ?? 0) + (columnShift ? 1 : 0);

  return {
    flag,
    itemsTotal,
    subtotalDelta,
    totalDelta,
    score,
    retryRecommended: flag === 'inconsistent',
    columnShift,
  };
}

export function pickBetterScan<T extends { consistency: ScanConsistency }>(first: T, second: T): T {
  if (second.consistency.flag === 'consistent' && first.consistency.flag !== 'consistent') return second;
  if (first.consistency.flag === 'consistent' && second.consistency.flag !== 'consistent') return first;
  if (second.consistency.score < first.consistency.score) return second;
  return first;
}
