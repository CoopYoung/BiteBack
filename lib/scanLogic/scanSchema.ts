export const SCAN_MAX_ITEMS = 40;
export const SCAN_MAX_IMAGE_BYTES = 4_000_000;
export const SCAN_TIMEOUT_MS = 20_000;
export const SCAN_NAME_MAX = 80;
export const SCAN_CITY_MAX = 80;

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
    const parsed = Number(value);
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

function asDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [year, month, day] = trimmed.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return trimmed;
}

function cityFromAddress(address: string, city: string): string {
  if (city) return city;
  const parts = address.split(',').map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) return clip(parts[parts.length - 2] ?? '', SCAN_CITY_MAX);
  return '';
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

export function validateVisionReceipt(payload: unknown): ScanValidation {
  const root = asRecord(payload);
  if (!root) return { ok: false, reason: 'unreadable' };

  if (root.isReceipt === false || root.is_receipt === false) {
    return { ok: false, reason: 'not_receipt' };
  }

  const restaurantName = asText(root.restaurantName ?? root.restaurant_name ?? root.restaurant, SCAN_NAME_MAX);
  const address = asText(root.address, 160);
  const city = cityFromAddress(address, asText(root.city, SCAN_CITY_MAX));
  const date = asDate(root.date ?? root.receiptDate ?? root.receipt_date);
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
    const name = asText(row.name ?? row.item_name ?? row.itemName, SCAN_NAME_MAX);
    if (!name) continue;
    const quantity = clampQuantity(row.quantity);
    const unitPrice = clampMoney(row.unitPrice ?? row.unit_price ?? row.price) ?? 0;
    items.push({
      name,
      quantity,
      unitPrice,
      price: Math.round(unitPrice * quantity * 100) / 100,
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
