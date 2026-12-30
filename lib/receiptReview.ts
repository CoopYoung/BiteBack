import { localDay } from '@/lib/localDay';
import { CITY_MAX, ITEM_NAME_MAX, RESTAURANT_NAME_MAX } from '@/lib/textLimits';
import { asNumber } from '@/lib/utils';

export const TOTAL_MISMATCH_TOLERANCE = 0.01;

export interface ReviewLineItem {
  item_name: string;
  price: number;
  quantity: number;
  calories: number | null;
}

export interface ReceiptReviewInput {
  restaurantName: string;
  city: string;
  date: string;
  subtotal: string;
  tax: string;
  tip: string;
  total: string;
  calories: string;
  items: ReviewLineItem[];
}

export interface ReceiptReviewValues {
  restaurantName: string;
  city: string;
  date: string;
  subtotal: number;
  tax: number;
  tip: number;
  total: number;
  calories: number;
  items: ReviewLineItem[];
}

export interface TotalsBreakdown {
  itemsTotal: number;
  tax: number;
  tip: number;
  computedTotal: number;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseOptionalAmount(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : Number.NaN;
}

/** Line amount is unit price times quantity. */
export function lineItemAmount(item: Pick<ReviewLineItem, 'price' | 'quantity'>): number {
  return roundMoney(asNumber(item.price) * asNumber(item.quantity));
}

export function sumLineItems(items: Array<Pick<ReviewLineItem, 'price' | 'quantity'>>): number {
  return roundMoney(items.reduce((sum, item) => sum + lineItemAmount(item), 0));
}

export function computedReceiptTotal(
  items: Array<Pick<ReviewLineItem, 'price' | 'quantity'>>,
  tax: number,
  tip: number,
  discount = 0,
): TotalsBreakdown {
  const itemsTotal = sumLineItems(items);
  const safeTax = Number.isFinite(tax) ? tax : 0;
  const safeTip = Number.isFinite(tip) ? tip : 0;
  const safeDiscount = Number.isFinite(discount) && discount > 0 ? discount : 0;
  return {
    itemsTotal,
    tax: roundMoney(safeTax),
    tip: roundMoney(safeTip),
    computedTotal: roundMoney(itemsTotal - safeDiscount + safeTax + safeTip),
  };
}

export function totalsMismatch(
  items: Array<Pick<ReviewLineItem, 'price' | 'quantity'>>,
  tax: number,
  tip: number,
  total: number,
  discount = 0,
): boolean {
  if (items.length === 0) return false;
  if (!Number.isFinite(total)) return false;
  const computed = computedReceiptTotal(items, tax, tip, discount).computedTotal;
  return Math.abs(computed - total) > TOTAL_MISMATCH_TOLERANCE;
}

export function impliedTip(subtotal: number, tax: number, total: number): number {
  return roundMoney(Math.max(0, total - subtotal - tax));
}

export function receiptDateInput(value: string | null | undefined): string {
  const day = value?.trim() ?? '';
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : '';
}

export function localCalendarDay(now: Date = new Date()): string {
  return localDay(now) ?? '';
}

export function isRealCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const parsed = new Date(year, month - 1, day);
  return parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day;
}

function oneYearBack(now: Date): string {
  const min = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate());
  return localCalendarDay(min);
}

/** Blank is allowed. A filled date must be a real day and not in the future. */
export function validateReceiptDate(value: string, now: Date = new Date()): string | null {
  const day = value.trim();
  if (!day) return null;
  if (!isRealCalendarDate(day)) return 'Enter a real calendar date';
  if (day > localCalendarDay(now)) return 'Date cannot be in the future';
  return null;
}

export function receiptDateWarning(value: string, now: Date = new Date()): string | null {
  const day = value.trim();
  if (!day || validateReceiptDate(day, now)) return null;
  if (day < oneYearBack(now)) {
    return 'This receipt is more than a year old. It can still be saved, but it may be left out of weekly trends and leaderboards.';
  }
  return null;
}

export function receiptDisplayDate(
  receiptDate: string | null | undefined,
  createdAt: string,
): string {
  const day = receiptDateInput(receiptDate);
  if (day && isRealCalendarDate(day)) {
    const year = Number(day.slice(0, 4));
    const month = Number(day.slice(5, 7));
    const date = Number(day.slice(8, 10));
    return new Date(year, month - 1, date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }
  const parsed = new Date(createdAt);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function isNegative(value: number | null): boolean {
  return value != null && Number.isFinite(value) && value < 0;
}

/**
 * Review validation. Restaurant is required. The diner needs at least one
 * item or a total. Amounts cannot be negative. Calories stay required so
 * the calories-per-dollar score can be stored.
 */
export function validateReceiptReview(input: ReceiptReviewInput): string | null {
  if (!input.restaurantName.trim()) {
    return 'Enter a restaurant name';
  }
  if (input.restaurantName.trim().length > RESTAURANT_NAME_MAX) {
    return 'Restaurant name is too long';
  }
  if (input.city.trim().length > CITY_MAX) {
    return 'City is too long';
  }

  const subtotal = parseOptionalAmount(input.subtotal);
  const tax = parseOptionalAmount(input.tax);
  const tip = parseOptionalAmount(input.tip);
  const total = parseOptionalAmount(input.total);
  const calories = parseOptionalAmount(input.calories);

  if ([subtotal, tax, tip, total, calories].some((value) => value != null && Number.isNaN(value))) {
    return 'Enter valid numbers';
  }
  if ([subtotal, tax, tip, total, calories].some(isNegative)) {
    return 'Amounts cannot be negative';
  }

  for (const item of input.items) {
    if (!item.item_name.trim()) return 'Each item needs a name';
    if (item.item_name.trim().length > ITEM_NAME_MAX) return 'Item name is too long';
    if (!Number.isFinite(item.price) || item.price < 0) return 'Amounts cannot be negative';
    if (!Number.isFinite(item.quantity) || item.quantity < 0) return 'Amounts cannot be negative';
    if (!(item.quantity > 0)) return 'Each item needs a quantity greater than 0';
    if (item.calories != null && (!Number.isFinite(item.calories) || item.calories < 0)) {
      return 'Amounts cannot be negative';
    }
  }

  const hasItem = input.items.length > 0;
  const hasTotal = total != null && total > 0;
  if (!hasItem && !hasTotal) {
    return 'Add at least one item or enter a total';
  }

  const dateError = validateReceiptDate(input.date);
  if (dateError) return dateError;

  if (calories == null || !(calories > 0)) {
    return 'Total and calories must be positive numbers';
  }

  const resolvedTotal =
    hasTotal ? total : computedReceiptTotal(input.items, tax ?? 0, tip ?? 0).computedTotal;
  if (!(resolvedTotal > 0)) {
    return 'Total and calories must be positive numbers';
  }

  return null;
}

export function resolveReviewValues(input: ReceiptReviewInput): ReceiptReviewValues {
  const tax = parseOptionalAmount(input.tax) ?? 0;
  const tip = parseOptionalAmount(input.tip) ?? 0;
  const itemsTotal = sumLineItems(input.items);
  const enteredSubtotal = parseOptionalAmount(input.subtotal);
  const subtotal = enteredSubtotal != null && enteredSubtotal > 0 ? enteredSubtotal : itemsTotal;
  const enteredTotal = parseOptionalAmount(input.total);
  const total =
    enteredTotal != null && enteredTotal > 0
      ? enteredTotal
      : computedReceiptTotal(input.items, tax, tip).computedTotal;
  const calories = parseOptionalAmount(input.calories) ?? 0;

  return {
    restaurantName: input.restaurantName.trim(),
    city: input.city.trim(),
    date: input.date.trim(),
    subtotal: roundMoney(subtotal),
    tax: roundMoney(tax),
    tip: roundMoney(tip),
    total: roundMoney(total),
    calories: Math.round(calories),
    items: input.items,
  };
}
