export const SCAN_MAX_ITEMS = 40;
export const SCAN_MAX_IMAGE_BYTES = 4_000_000;
export { SCAN_TIMEOUT_MS } from './scanTimeouts.ts';
export const SCAN_NAME_MAX = 80;
export const SCAN_CITY_MAX = 80;
export const SCAN_STATE_MAX = 40;
export const SCAN_POSTAL_MAX = 16;

export interface ParsedScanItem {
  name: string;
  quantity: number;
  unitPrice: number;
  price: number;
}

export interface ValidatedScan {
  restaurantName: string;
  address: string;
  city: string;
  state: string | null;
  postalCode: string | null;
  date: string | null;
  items: ParsedScanItem[];
  subtotal: number | null;
  tax: number | null;
  tip: number | null;
  total: number | null;
  currency: string;
  /** Positive discount or comp amount that was not folded into an item. */
  discount: number | null;
  taxIncluded: boolean;
  /** True when the printed date and the normalized date disagree, or the model said the date was not fully legible. */
  dateNeedsConfirm: boolean;
}

export type ScanValidation =
  | { ok: true; receipt: ValidatedScan }
  | { ok: false; reason: 'not_receipt' | 'unreadable' };

const CHAIN_CORRECTIONS: Array<{ pattern: RegExp; name: string }> = [
  { pattern: /^what\s*burger$/i, name: 'Whataburger' },
  { pattern: /^mcdonalds?$/i, name: "McDonald's" },
  { pattern: /^chick[\s-]*fil[\s-]*a$/i, name: 'Chick-fil-A' },
  { pattern: /^taco\s*bell$/i, name: 'Taco Bell' },
  { pattern: /^wendy'?s$/i, name: "Wendy's" },
  { pattern: /^burger\s*king$/i, name: 'Burger King' },
  { pattern: /^starbucks$/i, name: 'Starbucks' },
];

const INFORMATIONAL_LINE =
  /^(?:\d+\s+)?(?:\*{0,2}\s*)?(?:lane\b(?:\s*[a-z0-9]+)?|order\s*(?:#|number|no\.?)?\s*\d*|cashier|server|guest\s*count|table\s*\d+|thank you|visit us|survey|www\.|http)/i;

const MODIFIER_LINE =
  /^(?:no|easy|extra|add|without|hold|light|only|sub|substitute)\b|^(?:easy ice|no ice|light ice|no onion|extra cheese)$/i;

const DISCOUNT_LINE =
  /\b(?:disc(?:ount)?|comp(?:ed|limentary)?|coupon|promo|korting|rabatt|remise|sconto|% ?off|off\d|reward|free modifiers?|scr free)\b/i;

const NON_FOOD_LINE =
  /\b(?:visa|mastercard|amex|american express|discover card|debit|credit card|sbux card|gift card|apple pay|google pay|contactless|chip read|auth(?:orization)? code|approved|change due|cash tender|amount tendered|tendered|balance due|payment|pfand|deposit|bierkasten|leergut|statiegeld|zws|zwischensumme|running subtotal|subtotal|sub-total|tax|vat|btw|mwst|gst|hst|tip|gratuity|service charge|surcharge|mandate|delivery fee|service fee)\b/i;

const SAUCE_OR_PACKET_MODIFIER =
  /\b(?:sauce|dipping|dip|dressing|packet|pkt)\b/i;

const STANDALONE_CONDIMENT_ITEM =
  /\b(?:picante|salsa)\b.*\b(?:pc|pcs|pkt|packet|pk)\b|\b(?:pc|pcs|pkt|packet|pk)\b.*\b(?:picante|salsa)\b/i;

const COMBO_HEADER = /\b(?:cmb|combo|meal|menu)\b/i;

const PACK_SIZE_AFTER_QTY = /^(?:pc|pcs|pk|pkt|ct|pack|piece|pieces)\b/i;

const US_STATE =
  /\b(?:A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b\.?$/i;

const DAY_FIRST_CURRENCIES = new Set([
  'EUR', 'GBP', 'AUD', 'NZD', 'MYR', 'SGD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK',
  'HUF', 'ZAR', 'INR', 'BRL', 'MXN', 'ARS', 'CLP', 'COP', 'PHP', 'THB', 'IDR', 'HKD',
  'KRW', 'TRY', 'AED', 'SAR', 'JPY', 'CNY',
]);

const DAY_FIRST_PLACE =
  /\b(?:netherlands|holland|france|germany|deutschland|australia|united kingdom|england|scotland|wales|malaysia|japan|belgium|spain|italy|austria|switzerland|sweden|norway|denmark|ireland|new zealand|singapore|india|brazil|mexico)\b/i;

const TAX_INCLUDED_MARK =
  /\b(?:incl(?:uded|usive)?|including|ttc|btw|mwst|vat|gst|tva|iva)\b/i;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/[$,€£¥]/g, '').replace(/,/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampMoney(value: unknown): number | null {
  const parsed = asFiniteNumber(value);
  if (parsed == null) return null;
  if (parsed < 0) return 0;
  if (parsed > 100_000) return 100_000;
  return roundMoney(parsed);
}

function signedMoney(value: unknown): number | null {
  const parsed = asFiniteNumber(value);
  if (parsed == null) return null;
  if (parsed > 100_000) return 100_000;
  if (parsed < -100_000) return -100_000;
  return roundMoney(parsed);
}

function clampQuantity(value: unknown): number {
  const parsed = asFiniteNumber(value);
  if (parsed == null || parsed <= 0) return 1;
  if (parsed > 99) return 99;
  return Math.round(parsed * 100) / 100;
}

function asText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return clip(value, max);
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export interface ParseReceiptDateOptions {
  dayFirst?: boolean;
}

function yearFromToken(token: string): number {
  return Number(token.length === 2 ? `20${token}` : token);
}

function numericDate(first: number, second: number, year: number, dayFirst: boolean): string | null {
  if (first > 12 && second <= 12) return isoDate(year, second, first);
  if (second > 12 && first <= 12) return isoDate(year, first, second);
  if (dayFirst) return isoDate(year, second, first);
  return isoDate(year, first, second);
}

/** Accept ISO dates and common printed receipt dates, then store YYYY-MM-DD. */
export function parseReceiptDate(value: unknown, options: ParseReceiptDateOptions = {}): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const isoLoose = trimmed.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (isoLoose) return isoDate(Number(isoLoose[1]), Number(isoLoose[2]), Number(isoLoose[3]));

  const numeric = trimmed.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/);
  if (numeric) {
    return numericDate(Number(numeric[1]), Number(numeric[2]), yearFromToken(numeric[3]), options.dayFirst === true);
  }

  const named = trimmed.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[1].toLowerCase()];
    if (!month) return null;
    return isoDate(Number(named[3]), month, Number(named[2]));
  }

  const namedDayFirst = trimmed.match(/^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})$/);
  if (namedDayFirst) {
    const month = MONTHS[namedDayFirst[2].toLowerCase()];
    if (!month) return null;
    return isoDate(Number(namedDayFirst[3]), month, Number(namedDayFirst[1]));
  }

  return null;
}

export function inferDayFirstDate(input: {
  currency?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
}): boolean {
  return inferDateLocale(input) === 'day';
}

function inferDateLocale(input: {
  currency?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
}): 'day' | 'month' | 'unknown' {
  const currency = (input.currency ?? '').trim().toUpperCase();
  const place = `${input.address ?? ''} ${input.city ?? ''} ${input.state ?? ''}`;
  if (DAY_FIRST_PLACE.test(place)) return 'day';
  if (currency && currency !== 'USD' && DAY_FIRST_CURRENCIES.has(currency)) return 'day';
  if (currency === 'USD') return 'month';
  if (US_STATE.test((input.state ?? '').trim()) || US_STATE.test(place.trim())) return 'month';
  return 'unknown';
}

function stripLeadingQuantity(name: string): { name: string; quantity: number | null } {
  const match = name.trim().match(/^(\d+(?:\.\d+)?)\s*[x×]?\s+(.+)$/i);
  if (!match) return { name: name.trim(), quantity: null };
  const rest = match[2].trim();
  if (PACK_SIZE_AFTER_QTY.test(rest)) return { name: name.trim(), quantity: null };
  const quantity = Number(match[1]);
  if (!Number.isFinite(quantity) || quantity <= 0) return { name: name.trim(), quantity: null };
  return { name: rest, quantity };
}

export function correctRestaurantName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const compact = trimmed.replace(/[^a-z0-9]/gi, '');
  for (const chain of CHAIN_CORRECTIONS) {
    if (chain.pattern.test(trimmed) || chain.pattern.test(compact)) return chain.name;
  }
  return trimmed;
}

export function cityNameOnly(city: string, address = ''): string {
  const source = city.trim() || '';
  const fromAddress = (() => {
    const parts = address.split(',').map((part) => part.trim()).filter(Boolean);
    if (parts.length >= 2) return parts[parts.length - 2] ?? '';
    return '';
  })();
  let value = source || fromAddress;
  value = value.replace(/\d{5}(?:-\d{4})?$/, '').trim();
  value = value.replace(US_STATE, '').trim();
  value = value.replace(/,+$/, '').trim();
  if (value.includes(',')) {
    const parts = value.split(',').map((part) => part.trim()).filter(Boolean);
    value = parts[0] ?? value;
  }
  return clip(value, SCAN_CITY_MAX);
}

export function isInformationalName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (INFORMATIONAL_LINE.test(trimmed)) return true;
  if (/\blane\b/i.test(trimmed) && /\b(?:ave|avenue|st|street|rd|road|blvd)\b/i.test(trimmed)) return true;
  if (/^\*+.*\*+$/.test(trimmed) && /lane|order|cashier/i.test(trimmed)) return true;
  return false;
}

function isModifierName(name: string): boolean {
  return MODIFIER_LINE.test(name.trim());
}

function isDiscountName(name: string): boolean {
  return DISCOUNT_LINE.test(name.trim());
}

export function isNonFoodName(name: string): boolean {
  const trimmed = name.trim();
  if (NON_FOOD_LINE.test(trimmed)) return true;
  if (/^(?:\d+\s+)?(?:glas|glass|becher)(?:\s+(?:pfand|deposit|\d[\d.,]*))?$/i.test(trimmed)) return true;
  // Drop payment lines only. Food names such as "Tender Chicken" or "Bar Nuts" stay.
  const payment = trimmed.match(/^(?:cash|change|tender|bar)\b(.*)$/i);
  if (payment) {
    const rest = payment[1]
      .toLowerCase()
      .replace(/\b(?:payment|paid|received|due|back|tendered|amount|usd|eur|gbp|aud|myr|rm|chf)\b/g, '')
      .replace(/[\s:#().,+€£¥0-9$-]/g, '');
    if (rest === '') return true;
  }
  if (/^\$?\d+(?:[.,]\d{2})$/.test(trimmed)) return true;
  return false;
}

export function isDroppedScanItemName(name: string): boolean {
  return isInformationalName(name) || isNonFoodName(name) || isDiscountName(name);
}

function isStandaloneCondimentItem(name: string): boolean {
  return STANDALONE_CONDIMENT_ITEM.test(name.trim());
}

function isSauceModifier(name: string, price: number): boolean {
  if (isStandaloneCondimentItem(name)) return false;
  if (!SAUCE_OR_PACKET_MODIFIER.test(name)) return false;
  return price <= 0.009 || /^\(\s*\d+\s*\)/.test(name.trim());
}

function isComboHeader(name: string): boolean {
  return COMBO_HEADER.test(name);
}

function cityFromAddress(address: string, city: string): string {
  return cityNameOnly(city, address);
}

export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
    } catch {
      return null;
    }
  }
}

function itemPrices(
  row: Record<string, unknown>,
  quantity: number,
): { unitPrice: number; price: number; signed: number | null } {
  const unit = signedMoney(row.unitPrice ?? row.unit_price);
  const line = signedMoney(row.price ?? row.lineTotal ?? row.line_total ?? row.amount);
  const signed = line ?? (unit != null ? roundMoney(unit * quantity) : null);
  const unitAbs = unit != null ? Math.abs(unit) : null;
  const lineAbs = line != null ? Math.abs(line) : null;
  if (unitAbs != null && lineAbs != null) {
    return { unitPrice: unitAbs, price: lineAbs, signed };
  }
  if (lineAbs != null) {
    const unitPrice = quantity > 0 ? roundMoney(lineAbs / quantity) : lineAbs;
    return { unitPrice, price: lineAbs, signed };
  }
  if (unitAbs != null) {
    return { unitPrice: unitAbs, price: roundMoney(unitAbs * quantity), signed };
  }
  return { unitPrice: 0, price: 0, signed: 0 };
}

function attachModifier(items: ParsedScanItem[], name: string): void {
  const previous = items[items.length - 1];
  if (!previous) return;
  if (!previous.name.toLowerCase().includes(name.toLowerCase())) {
    previous.name = clip(`${previous.name}, ${name}`, SCAN_NAME_MAX);
  }
}

function readDeclaredDiscount(root: Record<string, unknown>): number {
  const declared = signedMoney(root.discount ?? root.discountTotal ?? root.discount_total ?? root.comps);
  if (declared == null || declared === 0) return 0;
  return Math.abs(declared);
}

function numericDateParts(value: string): { first: number; second: number; year: number } | null {
  const numeric = value.trim().match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})$/);
  if (!numeric) return null;
  return { first: Number(numeric[1]), second: Number(numeric[2]), year: yearFromToken(numeric[3]) };
}

function readPrintedDate(
  root: Record<string, unknown>,
  locale: 'day' | 'month' | 'unknown',
): string | null {
  const dayFirst = locale === 'day';
  const normalized = parseReceiptDate(root.date ?? root.receiptDate ?? root.receipt_date, { dayFirst });
  const hasPrinted = Object.prototype.hasOwnProperty.call(root, 'dateAsPrinted')
    || Object.prototype.hasOwnProperty.call(root, 'date_as_printed');
  if (!hasPrinted) {
    const rawDate = root.date ?? root.receiptDate ?? root.receipt_date;
    // An ISO date with no printed source is treated as a guess.
    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) return null;
    return normalized;
  }

  const printedRaw = root.dateAsPrinted ?? root.date_as_printed;
  if (printedRaw == null) return null;
  if (typeof printedRaw !== 'string' || !printedRaw.trim()) return null;

  const printed = parseReceiptDate(printedRaw, { dayFirst });
  const parts = numericDateParts(printedRaw);
  const ambiguous =
    parts != null && parts.first <= 12 && parts.second <= 12 && parts.first !== parts.second;
  // #79 preferred the printed text, but always parsed it as US month/day.
  // When the receipt is day-first, keep a correct ISO date or parse day-first.
  if (ambiguous && normalized && parts) {
    const monthFirst = isoDate(parts.year, parts.first, parts.second);
    const dayFirstIso = isoDate(parts.year, parts.second, parts.first);
    if (locale === 'day' && normalized === dayFirstIso) return normalized;
    if (locale === 'month' && normalized === monthFirst) return normalized;
    if (locale === 'unknown' && (normalized === monthFirst || normalized === dayFirstIso)) {
      return normalized;
    }
  }
  if (locale === 'unknown' && ambiguous) {
    return parseReceiptDate(printedRaw, { dayFirst: false }) ?? normalized;
  }
  return printed ?? normalized;
}

function dateNeedsConfirm(
  root: Record<string, unknown>,
  locale: 'day' | 'month' | 'unknown',
  resolved: string | null,
): boolean {
  if (root.dateLegible === false || root.date_legible === false) return true;
  const printedRaw = root.dateAsPrinted ?? root.date_as_printed;
  const modelRaw = root.date ?? root.receiptDate ?? root.receipt_date;
  if (typeof printedRaw !== 'string' || !printedRaw.trim()) return false;
  if (typeof modelRaw !== 'string' || !modelRaw.trim()) return false;
  const modelDate = parseReceiptDate(modelRaw, { dayFirst: locale === 'day' });
  if (!modelDate || !resolved) return false;
  return modelDate !== resolved;
}

function readTaxIncluded(root: Record<string, unknown>, tax: number | null, subtotal: number | null, total: number | null): boolean {
  if (root.taxIncluded === true || root.tax_included === true || root.vatIncluded === true) return true;
  const note = asText(root.taxNote ?? root.tax_note ?? root.notes, 160);
  if (note && TAX_INCLUDED_MARK.test(note)) return true;
  if (tax != null && tax > 0 && subtotal != null && total != null && Math.abs(subtotal - total) <= 0.05) return true;
  if (tax != null && tax > 0 && total != null && subtotal == null) return true;
  return false;
}

export function validateVisionReceipt(payload: unknown): ScanValidation {
  const root = asRecord(payload);
  if (!root) return { ok: false, reason: 'unreadable' };

  if (root.isReceipt === false || root.is_receipt === false) {
    return { ok: false, reason: 'not_receipt' };
  }

  const restaurantName = correctRestaurantName(
    asText(root.restaurantName ?? root.restaurant_name ?? root.restaurant, SCAN_NAME_MAX),
  );
  const address = asText(root.address, 160);
  const city = cityFromAddress(address, asText(root.city, SCAN_CITY_MAX));
  const stateRaw = asText(root.state ?? root.region, SCAN_STATE_MAX);
  const postalRaw = asText(root.postalCode ?? root.postal_code ?? root.zip, SCAN_POSTAL_MAX);
  const currencyRaw = asText(root.currency, 8).toUpperCase();
  const currency = currencyRaw || 'USD';
  const dateLocale = inferDateLocale({
    currency: currencyRaw || null,
    address,
    city,
    state: stateRaw,
  });
  // Prefer the verbatim printed date: the normalized date is sometimes
  // converted with the wrong month even when the printed text was read right.
  // An explicit null printed date means none was on the receipt; do not keep a guess.
  // Day-first locales must not re-parse 4/2/2023 as April 2.
  const date = readPrintedDate(root, dateLocale);
  const confirmDate = dateNeedsConfirm(root, dateLocale, date);
  const subtotal = clampMoney(root.subtotal);
  const tax = clampMoney(root.tax);
  const tip = clampMoney(root.tip);
  const total = clampMoney(root.total);
  const taxIncluded = readTaxIncluded(root, tax, subtotal, total);

  const rawItems = Array.isArray(root.items) ? root.items : Array.isArray(root.lineItems) ? root.lineItems : [];
  const items: ParsedScanItem[] = [];
  let discountTotal = 0;
  for (const entry of rawItems.slice(0, SCAN_MAX_ITEMS)) {
    const row = asRecord(entry);
    if (!row) continue;
    const rawName = asText(row.name ?? row.item_name ?? row.itemName, SCAN_NAME_MAX);
    if (!rawName) continue;
    if (isInformationalName(rawName)) continue;

    const stripped = stripLeadingQuantity(rawName);
    const quantity = row.quantity != null ? clampQuantity(row.quantity) : clampQuantity(stripped.quantity ?? 1);
    const keepCountedName = isStandaloneCondimentItem(rawName) && stripped.quantity != null;
    const name = clip(keepCountedName ? rawName : stripped.name || rawName, SCAN_NAME_MAX);
    if (!name) continue;

    const prices = itemPrices(row, quantity);
    const signed = prices.signed ?? prices.price;
    const kind = asText(row.kind ?? row.type ?? row.lineType, 24).toLowerCase();

    if (kind === 'discount' || kind === 'comp' || isDiscountName(name) || (signed != null && signed < 0)) {
      // Keep the food item at its printed price and record the comp separately.
      // Folding a comp into the item and also returning the discount double-counts it.
      discountTotal = roundMoney(discountTotal + Math.abs(signed ?? 0));
      continue;
    }

    if (kind === 'payment' || kind === 'deposit' || kind === 'subtotal' || kind === 'tax' || kind === 'tip' || kind === 'total' || isDroppedScanItemName(name)) {
      continue;
    }

    if ((kind === 'modifier' || isModifierName(name) || isSauceModifier(name, prices.price)) && items.length > 0) {
      attachModifier(items, name);
      continue;
    }

    const previous = items[items.length - 1];
    if (
      previous &&
      isComboHeader(previous.name) &&
      (prices.price <= 0.009 || Math.abs(prices.price - previous.price) <= 0.05)
    ) {
      attachModifier(items, name);
      continue;
    }

    items.push({
      name,
      quantity,
      unitPrice: prices.unitPrice,
      price: prices.price,
    });
  }

  const declaredDiscount = readDeclaredDiscount(root);
  if (declaredDiscount > discountTotal) discountTotal = declaredDiscount;

  const looksLikeReceipt =
    restaurantName.length > 0 || items.length > 0 || (total != null && total > 0);
  if (!looksLikeReceipt) return { ok: false, reason: 'not_receipt' };

  return {
    ok: true,
    receipt: {
      restaurantName,
      address,
      city,
      state: stateRaw || null,
      postalCode: postalRaw || null,
      date,
      items,
      subtotal,
      tax,
      tip,
      total,
      currency,
      discount: discountTotal > 0 ? discountTotal : null,
      taxIncluded,
      dateNeedsConfirm: confirmDate,
    },
  };
}

export function imageByteLength(base64: string): number {
  const cleaned = base64.replace(/\s/g, '');
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((cleaned.length * 3) / 4) - padding);
}

export function isOwnedReceiptPath(path: string, userId: string): boolean {
  const trimmed = path.trim();
  if (!trimmed.startsWith(`${userId}/`)) return false;
  return /^[^/\\]+\/[^/\\]+\/original\.(jpg|png|webp)$/.test(trimmed);
}
