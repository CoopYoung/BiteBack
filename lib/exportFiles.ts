import type { LineItem, Receipt, UserDataExport } from '@/types';

export const EXPORT_JSON_FILENAME = 'biteback-export.json';
export const EXPORT_CSV_FILENAME = 'biteback-receipts.csv';
export const EXPORT_RATE_LIMIT_MESSAGE = 'Too many exports. Try again later.';

const CSV_COLUMNS = [
  'receipt_id',
  'restaurant_name',
  'location_city',
  'country',
  'receipt_date',
  'created_at',
  'subtotal',
  'tax',
  'total',
  'total_calories',
  'calories_per_dollar',
  'item_name',
  'quantity',
  'price',
  'calories',
] as const;

/**
 * Text a spreadsheet would run as a formula. Restaurant and item names are
 * typed by diners (or read from a receipt), so a name like `=HYPERLINK(...)`
 * must not execute when the CSV is opened in Excel, Sheets, or Numbers.
 */
const CSV_FORMULA_START = /^[=+\-@\t\r]/;

function csvCell(value: string | number | null | undefined): string {
  if (value == null) return '';
  let text = String(value);
  // Only text is neutralized. Numeric columns (prices, totals) stay numbers,
  // so a negative amount is not turned into text.
  if (typeof value === 'string' && CSV_FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** One CSV row per line item, or one row for a receipt with no items. */
export function receiptsToCsv(receipts: Receipt[], lineItems: LineItem[]): string {
  const itemsByReceipt = new Map<string, LineItem[]>();
  for (const item of lineItems) {
    const list = itemsByReceipt.get(item.receipt_id) ?? [];
    list.push(item);
    itemsByReceipt.set(item.receipt_id, list);
  }

  const rows = [CSV_COLUMNS.join(',')];
  for (const receipt of receipts) {
    const items = itemsByReceipt.get(receipt.id) ?? [];
    const base = [
      receipt.id,
      receipt.restaurant_name,
      receipt.location_city ?? '',
      receipt.country ?? '',
      receipt.receipt_date ?? '',
      receipt.created_at,
      receipt.subtotal,
      receipt.tax,
      receipt.total,
      receipt.total_calories,
      receipt.calories_per_dollar,
    ];
    if (items.length === 0) {
      rows.push([...base, '', '', '', ''].map(csvCell).join(','));
      continue;
    }
    for (const item of items) {
      rows.push(
        [...base, item.item_name, item.quantity, item.price, item.calories ?? ''].map(csvCell).join(','),
      );
    }
  }
  return `${rows.join('\n')}\n`;
}

export function exportJsonText(data: UserDataExport): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

function downloadOnWeb(filename: string, contents: string, mimeType: string): void {
  if (typeof document === 'undefined') {
    throw new Error('Could not download the export');
  }
  const blob = new Blob([contents], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

async function writeNativeFile(filename: string, contents: string): Promise<string> {
  const FileSystem = require('expo-file-system/legacy') as {
    cacheDirectory: string | null;
    writeAsStringAsync: (path: string, contents: string) => Promise<void>;
  };
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Could not write the export');
  const path = `${directory}${filename}`;
  await FileSystem.writeAsStringAsync(path, contents);
  return path;
}

async function deleteNativeExportFiles(): Promise<void> {
  try {
    const FileSystem = require('expo-file-system/legacy') as {
      cacheDirectory: string | null;
      deleteAsync: (path: string, options?: { idempotent?: boolean }) => Promise<void>;
    };
    const directory = FileSystem.cacheDirectory;
    if (!directory) return;
    await FileSystem.deleteAsync(`${directory}${EXPORT_JSON_FILENAME}`, { idempotent: true });
    await FileSystem.deleteAsync(`${directory}${EXPORT_CSV_FILENAME}`, { idempotent: true });
  } catch {
    // Cache cleanup is best effort after the share sheet closes.
  }
}

async function shareNativeFile(uri: string, mimeType: string, dialogTitle: string): Promise<void> {
  const Sharing = require('expo-sharing') as {
    isAvailableAsync: () => Promise<boolean>;
    shareAsync: (
      uri: string,
      options?: { mimeType?: string; dialogTitle?: string; UTI?: string },
    ) => Promise<void>;
  };
  const available = await Sharing.isAvailableAsync();
  if (!available) throw new Error('Sharing is not available on this device');
  await Sharing.shareAsync(uri, { mimeType, dialogTitle });
}

/**
 * Save the JSON export and receipts CSV.
 * Native writes both files to the cache directory and opens the share sheet.
 * Web downloads both files.
 */
export async function deliverUserDataExport(data: UserDataExport): Promise<'shared' | 'downloaded'> {
  const json = exportJsonText(data);
  const csv = receiptsToCsv(data.receipts, data.line_items);
  const { Platform } = require('react-native') as { Platform: { OS: string } };

  if (Platform.OS === 'web') {
    downloadOnWeb(EXPORT_JSON_FILENAME, json, 'application/json');
    downloadOnWeb(EXPORT_CSV_FILENAME, csv, 'text/csv');
    return 'downloaded';
  }

  try {
    const jsonUri = await writeNativeFile(EXPORT_JSON_FILENAME, json);
    const csvUri = await writeNativeFile(EXPORT_CSV_FILENAME, csv);
    await shareNativeFile(jsonUri, 'application/json', 'Export my data');
    await shareNativeFile(csvUri, 'text/csv', 'Export receipts');
    return 'shared';
  } finally {
    await deleteNativeExportFiles();
  }
}

export function isExportRateLimitError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error ?? '');
  return text.includes('Too many exports');
}
