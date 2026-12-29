/**
 * Shared receipt-vision schema, mapping, and request limits.
 * Edge Functions and unit tests import this module. It has no React Native
 * or Deno APIs so both runtimes can use it.
 */

export const SCAN_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const SCAN_ITEM_MAX = 40;
export const SCAN_TIMEOUT_MS = 20_000;
export const SCAN_DAILY_CAP = 30;
export const SCAN_NAME_MAX = 80;
export const SCAN_CITY_MAX = 80;
export const SCAN_ADDRESS_MAX = 200;
export const SCAN_CURRENCY_MAX = 8;
export const DEFAULT_VISION_BASE_URL = 'https://api.x.ai/v1';

export const RECEIPT_IMAGE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/original\.(jpg|png|webp)$/i;

export type ReceiptParseStatus =
  | 'ok'
  | 'manual'
  | 'unconfigured'
  | 'failed'
  | 'not_receipt'
  | 'rate_limited';

export interface ParsedLineItem {
  name: string;
  price: number;
  quantity: number;
  calories: number | null;
  estimated?: boolean;
  foodDescription?: string | null;
  fdcId?: number | null;
  confidence?: 'high' | 'medium' | 'low' | null;
}

export interface ParsedReceipt {
  restaurantName: string;
  city: string;
  date: string | null;
  items: ParsedLineItem[];
  subtotal: number | null;
  tax: number | null;
  tip: number | null;
  total: number | null;
  rawText: string;
  status: ReceiptParseStatus;
  message: string;
}

export interface VisionReceiptJson {
  isReceipt: boolean;
  restaurantName: string;
  address: string | null;
  city: string | null;
  receiptDate: string | null;
  items: Array<{ name: string; quantity: number; unitPrice: number }>;
  subtotal: number | null;
  tax: number | null;
  tip: number | null;
  total: number | null;
  currency: string;
}

export function emptyParsedReceipt(
  status: ReceiptParseStatus = 'manual',
  message = '',
): ParsedReceipt {
  return {
    restaurantName: '',
    city: '',
    date: null,
    items: [],
    subtotal: null,
    tax: null,
    tip: null,
    total: null,
    rawText: '',
    status,
    message,
  };
}

export function clipText(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function clampMoney(value: unknown): number | null {
  const parsed = asFiniteNumber(value);
  if (parsed == null) return null;
  if (parsed < 0) return 0;
  if (parsed > 100_000) return 100_000;
  return Math.round(parsed * 100) / 100;
}

export function clampQuantity(value: unknown): number {
  const parsed = asFiniteNumber(value);
  if (parsed == null || parsed <= 0) return 1;
  return Math.min(99, Math.max(1, Math.round(parsed)));
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('empty model response');
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('model response was not JSON');
  return JSON.parse(candidate.slice(start, end + 1)) as unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function validateVisionReceipt(payload: unknown): VisionReceiptJson {
  const row = asRecord(payload);
  if (!row) throw new Error('receipt payload was not an object');

  const isReceipt = row.isReceipt !== false && row.is_receipt !== false;
  const restaurantName = clipText(
    asString(row.restaurantName ?? row.restaurant_name ?? row.restaurant),
    SCAN_NAME_MAX,
  );
  const addressRaw = asString(row.address);
  const city = clipText(asString(row.city), SCAN_CITY_MAX);
  const dateRaw = asString(row.receiptDate ?? row.receipt_date ?? row.date).trim();
  const receiptDate = dateRaw && isCalendarDate(dateRaw) ? dateRaw : null;
  const currency = clipText(asString(row.currency) || 'USD', SCAN_CURRENCY_MAX).toUpperCase();

  const rawItems = Array.isArray(row.items) ? row.items : [];
  const items: VisionReceiptJson['items'] = [];
  for (const entry of rawItems.slice(0, SCAN_ITEM_MAX)) {
    const item = asRecord(entry);
    if (!item) continue;
    const name = clipText(asString(item.name ?? item.item_name), SCAN_NAME_MAX);
    if (!name) continue;
    const unitPrice = clampMoney(item.unitPrice ?? item.unit_price ?? item.price) ?? 0;
    items.push({
      name,
      quantity: clampQuantity(item.quantity),
      unitPrice,
    });
  }

  const looksLikeReceipt =
    isReceipt && (items.length > 0 || restaurantName.length > 0 || clampMoney(row.total) != null);
  if (!looksLikeReceipt) {
    throw new Error('not_receipt');
  }

  return {
    isReceipt: true,
    restaurantName,
    address: addressRaw ? clipText(addressRaw, SCAN_ADDRESS_MAX) : null,
    city: city || null,
    receiptDate,
    items,
    subtotal: clampMoney(row.subtotal),
    tax: clampMoney(row.tax),
    tip: clampMoney(row.tip),
    total: clampMoney(row.total),
    currency: currency || 'USD',
  };
}

export function mapVisionReceipt(parsed: VisionReceiptJson): ParsedReceipt {
  return {
    restaurantName: parsed.restaurantName,
    city: parsed.city ?? '',
    date: parsed.receiptDate,
    items: parsed.items.map((item) => ({
      name: item.name,
      price: item.unitPrice,
      quantity: item.quantity,
      calories: null,
    })),
    subtotal: parsed.subtotal,
    tax: parsed.tax,
    tip: parsed.tip,
    total: parsed.total,
    rawText: JSON.stringify({
      restaurantName: parsed.restaurantName,
      city: parsed.city,
      receiptDate: parsed.receiptDate,
      itemCount: parsed.items.length,
      currency: parsed.currency,
    }),
    status: 'ok',
    message: 'Check the scanned values before saving. You can edit every field.',
  };
}

export function decodeBase64ByteLength(base64: string): number {
  const cleaned = base64.replace(/\s/g, '');
  if (!cleaned) return 0;
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return Math.floor((cleaned.length * 3) / 4) - padding;
}

export function mimeFromPath(path: string): string {
  if (path.endsWith('.png')) return 'image/png';
  if (path.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function visionChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '') || DEFAULT_VISION_BASE_URL;
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

export const VISION_SYSTEM_PROMPT = [
  'You read restaurant receipt photos for a calorie-per-dollar app.',
  'Return only strict JSON with this shape:',
  '{',
  '  "isReceipt": boolean,',
  '  "restaurantName": string,',
  '  "address": string | null,',
  '  "city": string | null,',
  '  "receiptDate": "YYYY-MM-DD" | null,',
  '  "items": [{"name": string, "quantity": number, "unitPrice": number}],',
  '  "subtotal": number | null,',
  '  "tax": number | null,',
  '  "tip": number | null,',
  '  "total": number | null,',
  '  "currency": string',
  '}',
  'If the image is not a receipt, set isReceipt to false and leave items empty.',
  'Use the printed unit price. Quantity defaults to 1. Do not invent items.',
].join('\n');

export function visionUserPrompt(): string {
  return 'Read this receipt photo and return only the JSON object.';
}

export function readVisionMessageContent(payload: unknown): string {
  const row = asRecord(payload);
  const choices = row && Array.isArray(row.choices) ? row.choices : [];
  const first = asRecord(choices[0]);
  const message = first ? asRecord(first.message) : null;
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        const record = asRecord(part);
        return record && typeof record.text === 'string' ? record.text : '';
      })
      .join('\n');
  }
  throw new Error('vision provider returned no text');
}

export function clientSafeScanError(code: string): { status: number; error: string; message: string } {
  if (code === 'unconfigured') {
    return {
      status: 503,
      error: 'unconfigured',
      message: 'Receipt reading is not set up yet. Enter the details yourself.',
    };
  }
  if (code === 'unauthorized') {
    return { status: 401, error: 'unauthorized', message: 'Please sign in again.' };
  }
  if (code === 'rate_limited') {
    return {
      status: 429,
      error: 'rate_limited',
      message: 'Too many scans today. Enter the details yourself, or try again tomorrow.',
    };
  }
  if (code === 'not_receipt') {
    return {
      status: 422,
      error: 'not_receipt',
      message: 'That photo does not look like a receipt. Enter the details yourself.',
    };
  }
  if (code === 'too_large') {
    return {
      status: 413,
      error: 'too_large',
      message: 'That photo is too large to scan. Enter the details yourself.',
    };
  }
  if (code === 'timeout') {
    return {
      status: 504,
      error: 'timeout',
      message: 'Receipt reading timed out. Enter the details yourself.',
    };
  }
  return {
    status: 502,
    error: 'failed',
    message: 'Could not read this receipt. Enter the details yourself.',
  };
}
