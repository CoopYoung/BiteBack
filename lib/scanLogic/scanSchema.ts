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
  /^(?:no|easy|extra|add|without|hold|light|only|sub|substitute)\b|\b(?:easy ice|no ice|light ice|no onion|extra cheese)\b/i;

const US_STATE =
  /\b(?:A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\b\.?$/i;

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
    const parsed = Number(value.replace(/[$,]/g, ''));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function clampMoney(value: unknown): number | null {
  const parsed = asFiniteNumber(value);
  if (parsed == null) return null;
  if (parsed < 0) return 0;
  if (parsed > 100_000) return 100_000;
  return Math.round(parsed * 100) / 100;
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

/** Accept ISO dates and common printed receipt dates, then store YYYY-MM-DD. */
export function parseReceiptDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const us = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if (us) {
    const year = Number(us[3].length === 2 ? `20${us[3]}` : us[3]);
    return isoDate(year, Number(us[1]), Number(us[2]));
  }

  const named = trimmed.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[1].toLowerCase()];
    if (!month) return null;
    return isoDate(Number(named[3]), month, Number(named[2]));
  }

  return null;
}

function stripLeadingQuantity(name: string): { name: string; quantity: number | null } {
  const match = name.trim().match(/^(\d+(?:\.\d+)?)\s*[x×]?\s+(.+)$/i);
  if (!match) return { name: name.trim(), quantity: null };
  const quantity = Number(match[1]);
  if (!Number.isFinite(quantity) || quantity <= 0) return { name: name.trim(), quantity: null };
  return { name: match[2].trim(), quantity };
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

function isInformationalName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (INFORMATIONAL_LINE.test(trimmed)) return true;
  if (/^\*+.*\*+$/.test(trimmed) && /lane|order|cashier/i.test(trimmed)) return true;
  return false;
}

function isModifierName(name: string): boolean {
  return MODIFIER_LINE.test(name.trim());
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
): { unitPrice: number; price: number } {
  const unit = clampMoney(row.unitPrice ?? row.unit_price);
  const line = clampMoney(row.price ?? row.lineTotal ?? row.line_total ?? row.amount);
  if (unit != null && line != null) {
    return { unitPrice: unit, price: line };
  }
  if (line != null) {
    const unitPrice = quantity > 0 ? Math.round((line / quantity) * 100) / 100 : line;
    return { unitPrice, price: line };
  }
  if (unit != null) {
    return { unitPrice: unit, price: Math.round(unit * quantity * 100) / 100 };
  }
  return { unitPrice: 0, price: 0 };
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
  // Prefer the verbatim printed date: the normalized date is sometimes
  // converted with the wrong month even when the printed text was read right.
  const printedDate = parseReceiptDate(root.dateAsPrinted ?? root.date_as_printed);
  const date = printedDate ?? parseReceiptDate(root.date ?? root.receiptDate ?? root.receipt_date);
  const subtotal = clampMoney(root.subtotal);
  const tax = clampMoney(root.tax);
  const tip = clampMoney(root.tip);
  const total = clampMoney(root.total);
  const currencyRaw = asText(root.currency, 8).toUpperCase();
  const currency = currencyRaw || 'USD';

  const rawItems = Array.isArray(root.items) ? root.items : Array.isArray(root.lineItems) ? root.lineItems : [];
  const items: ParsedScanItem[] = [];
  for (const entry of rawItems.slice(0, SCAN_MAX_ITEMS)) {
    const row = asRecord(entry);
    if (!row) continue;
    const rawName = asText(row.name ?? row.item_name ?? row.itemName, SCAN_NAME_MAX);
    if (!rawName) continue;
    if (isInformationalName(rawName)) continue;

    const stripped = stripLeadingQuantity(rawName);
    const quantity = row.quantity != null ? clampQuantity(row.quantity) : clampQuantity(stripped.quantity ?? 1);
    const name = clip(stripped.name || rawName, SCAN_NAME_MAX);
    if (!name) continue;

    if (isModifierName(name) && items.length > 0) {
      const previous = items[items.length - 1];
      if (previous && !previous.name.toLowerCase().includes(name.toLowerCase())) {
        previous.name = clip(`${previous.name}, ${name}`, SCAN_NAME_MAX);
      }
      continue;
    }

    const prices = itemPrices(row, quantity);
    items.push({
      name,
      quantity,
      unitPrice: prices.unitPrice,
      price: prices.price,
    });
  }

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
