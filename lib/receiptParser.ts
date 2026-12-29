/**
 * Receipt parsing slot.
 *
 * The default parser sends the photo to the scan-receipt Edge Function,
 * which calls a vision model. The API key stays in Supabase secrets.
 * If the function is missing or fails, the diner types the review form.
 * Demo mode returns a canned receipt and makes no network call.
 */

import { scanReceiptImage } from '@/lib/api/scan';
import {
  emptyParsedReceipt,
  type ParsedLineItem,
  type ParsedReceipt,
} from '@/lib/scanVision';

export type { ParsedLineItem, ParsedReceipt };

export interface ReceiptParseOptions {
  imagePath?: string | null;
}

export interface ReceiptParser {
  parse(imageUri: string, options?: ReceiptParseOptions): Promise<ParsedReceipt>;
}

export { emptyParsedReceipt };

/**
 * Manual fallback: the photo is stored, and the diner fills the review form.
 */
export class ManualReceiptParser implements ReceiptParser {
  async parse(imageUri: string, options?: ReceiptParseOptions): Promise<ParsedReceipt> {
    void imageUri;
    void options;
    return emptyParsedReceipt('manual', '');
  }
}

/**
 * Default scan path. Calls the vision Edge Function through lib/api/scan.
 */
export class VisionReceiptParser implements ReceiptParser {
  async parse(imageUri: string, options?: ReceiptParseOptions): Promise<ParsedReceipt> {
    return scanReceiptImage({ imageUri, imagePath: options?.imagePath });
  }
}

/**
 * Offline placeholder kept for tests that need a parser with no network.
 */
export class UnconfiguredOcrReceiptParser implements ReceiptParser {
  async parse(imageUri: string, options?: ReceiptParseOptions): Promise<ParsedReceipt> {
    void imageUri;
    void options;
    return emptyParsedReceipt(
      'unconfigured',
      'Receipt reading is not set up yet. Enter the details yourself.',
    );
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
  options?: ReceiptParseOptions,
): Promise<ParsedReceipt> {
  const uri = imageUri.trim();
  if (!uri) return emptyParsedReceipt('manual', '');
  try {
    return await getReceiptParser().parse(uri, options);
  } catch {
    return emptyParsedReceipt(
      'failed',
      'Could not read this receipt. Enter the details yourself.',
    );
  }
}
