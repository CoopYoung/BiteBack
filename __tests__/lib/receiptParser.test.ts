import {
  ManualReceiptParser,
  UnconfiguredOcrReceiptParser,
  VisionReceiptParser,
  emptyParsedReceipt,
  getReceiptParser,
  parseReceiptImage,
  resetReceiptParser,
  setReceiptParser,
  type ReceiptParser,
} from '@/lib/receiptParser';

jest.mock('@/lib/api/scan', () => ({
  scanReceiptImage: jest.fn(),
}));

import { scanReceiptImage } from '@/lib/api/scan';

describe('receipt parser', () => {
  afterEach(() => {
    resetReceiptParser();
    jest.clearAllMocks();
  });

  it('defaults to the vision parser', async () => {
    expect(getReceiptParser()).toBeInstanceOf(VisionReceiptParser);
    (scanReceiptImage as jest.Mock).mockResolvedValue({
      ...emptyParsedReceipt('ok', 'Check the scanned values before saving. You can edit every field.'),
      restaurantName: 'Vision Grill',
      total: 12,
    });
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(
      expect.objectContaining({ restaurantName: 'Vision Grill', total: 12, status: 'ok' }),
    );
  });

  it('returns an empty receipt when the image URI is blank', async () => {
    await expect(parseReceiptImage('  ')).resolves.toEqual(emptyParsedReceipt('manual', ''));
  });

  it('lets a later provider fill the review form', async () => {
    const provider: ReceiptParser = {
      parse: async () => ({
        ...emptyParsedReceipt('ok'),
        restaurantName: 'Parsed Grill',
        total: 12,
      }),
    };
    setReceiptParser(provider);
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(
      expect.objectContaining({ restaurantName: 'Parsed Grill', total: 12 }),
    );
  });

  it('falls back to manual entry when the active parser throws', async () => {
    setReceiptParser({
      parse: async () => {
        throw new Error('ocr down');
      },
    });
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(
      emptyParsedReceipt('failed', 'Could not read this receipt. Enter the details yourself.'),
    );
  });

  it('keeps the unconfigured placeholder offline', async () => {
    const placeholder = new UnconfiguredOcrReceiptParser();
    await expect(placeholder.parse('file://receipt.jpg')).resolves.toEqual(
      emptyParsedReceipt(
        'unconfigured',
        'Receipt reading is not set up yet. Enter the details yourself.',
      ),
    );
  });

  it('keeps the manual parser empty', async () => {
    const manual = new ManualReceiptParser();
    await expect(manual.parse('file://receipt.jpg')).resolves.toEqual(emptyParsedReceipt('manual', ''));
  });
});
