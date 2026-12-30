/**
 * Receipt parsing slot.
 *
 * The default parser asks the scan-receipt Edge Function to read the photo.
 * A failed scan returns an empty receipt plus a friendly message so the
 * diner can type the review form. API keys stay in Supabase secrets.
 */

import { scanReceiptPhoto } from '@/lib/api/scan';
import type { ScanErrorCode, ScanTier } from '@/lib/scanLogic/scanErrors';
import type { ScanQuota } from '@/lib/api/scan';

export interface ParsedLineItem {
  name: string;
  price: number;
  quantity: number;
  calories: number | null;
}

export interface ParsedReceipt {
  restaurantName: string;
  city: string;
  /** ISO calendar date (YYYY-MM-DD) when the parser captured one. */
  date: string | null;
  items: ParsedLineItem[];
  subtotal: number | null;
  tax: number | null;
  tip: number | null;
  total: number | null;
  rawText: string;
  scanError?: ScanErrorCode | null;
  scanMessage?: string | null;
  scanTier?: ScanTier | null;
  scanQuota?: ScanQuota | null;
  consistency?: 'consistent' | 'inconsistent' | 'unknown' | null;
  discount?: number | null;
  taxIncluded?: boolean | null;
  extractionConfidence?: 'high' | 'medium' | 'low' | null;
  extractionWarning?: string | null;
  retakeRecommended?: boolean | null;
  dateNeedsConfirm?: boolean | null;
}

export interface ReceiptParser {
  parse(imageUri: string, options?: ParseReceiptOptions): Promise<ParsedReceipt>;
}

export interface ParseReceiptOptions {
  imagePath?: string | null;
  imageHash?: string | null;
  receiptId?: string | null;
}

export function emptyParsedReceipt(): ParsedReceipt {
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
    scanError: null,
    scanMessage: null,
    scanTier: null,
    scanQuota: null,
    consistency: null,
    discount: null,
    taxIncluded: null,
    extractionConfidence: null,
    extractionWarning: null,
    retakeRecommended: null,
    dateNeedsConfirm: null,
  };
}

/**
 * Manual fallback: the photo is stored, and the diner fills the review form.
 */
export class ManualReceiptParser implements ReceiptParser {
  async parse(imageUri: string): Promise<ParsedReceipt> {
    void imageUri;
    return emptyParsedReceipt();
  }
}

export class VisionReceiptParser implements ReceiptParser {
  async parse(imageUri: string, options?: ParseReceiptOptions): Promise<ParsedReceipt> {
    return scanReceiptPhoto({
      imageUri,
      imagePath: options?.imagePath,
      imageHash: options?.imageHash,
      receiptId: options?.receiptId,
    });
  }
}

let activeParser: ReceiptParser = new VisionReceiptParser();

export function getReceiptParser(): ReceiptParser {
  return activeParser;
}

export function setReceiptParser(parser: ReceiptParser): void {
  activeParser = parser;
}

export function resetReceiptParser(): void {
  activeParser = new VisionReceiptParser();
}

export async function parseReceiptImage(
  imageUri: string,
  options?: ParseReceiptOptions,
): Promise<ParsedReceipt> {
  const uri = imageUri.trim();
  if (!uri) return emptyParsedReceipt();
  try {
    return await getReceiptParser().parse(uri, options);
  } catch {
    return {
      ...emptyParsedReceipt(),
      scanError: 'unavailable',
      scanMessage: 'This receipt could not be read. Enter the details below.',
    };
  }
}
