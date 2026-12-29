/**
 * Receipt parsing slot.
 *
 * Today's default is manual entry: the diner types the restaurant, items,
 * and totals on the review screen. A future OCR provider implements
 * ReceiptParser and is registered with setReceiptParser. That provider's
 * API key must stay outside this repo (environment or a server). Do not
 * commit keys, and do not call an OCR or Nutritionix API from this module.
 */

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
}

export interface ReceiptParser {
  parse(imageUri: string): Promise<ParsedReceipt>;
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
  };
}

/**
 * Current scan behavior: the photo is stored, and the diner fills the
 * review form by hand. The image URI is accepted so a later provider can
 * use the same call.
 */
export class ManualReceiptParser implements ReceiptParser {
  async parse(imageUri: string): Promise<ParsedReceipt> {
    void imageUri;
    return emptyParsedReceipt();
  }
}

/**
 * Placeholder for a future OCR provider. It does not read the photo and
 * does not use a network. Swap it by calling setReceiptParser with a real
 * ReceiptParser once a package and key are approved.
 */
export class UnconfiguredOcrReceiptParser implements ReceiptParser {
  async parse(imageUri: string): Promise<ParsedReceipt> {
    void imageUri;
    return emptyParsedReceipt();
  }
}

let activeParser: ReceiptParser = new ManualReceiptParser();

export function getReceiptParser(): ReceiptParser {
  return activeParser;
}

export function setReceiptParser(parser: ReceiptParser): void {
  activeParser = parser;
}

export function resetReceiptParser(): void {
  activeParser = new ManualReceiptParser();
}

export async function parseReceiptImage(imageUri: string): Promise<ParsedReceipt> {
  const uri = imageUri.trim();
  if (!uri) return emptyParsedReceipt();
  try {
    return await getReceiptParser().parse(uri);
  } catch {
    // A failed parse must not block the scan. The diner can type the receipt.
    return emptyParsedReceipt();
  }
}
