import {
  ManualReceiptParser,
  VisionReceiptParser,
  emptyParsedReceipt,
  getReceiptParser,
  parseReceiptImage,
  resetReceiptParser,
  setReceiptParser,
  type ReceiptParser,
} from '@/lib/receiptParser';

jest.mock('@/lib/api/scan', () => ({
  scanReceiptPhoto: jest.fn(),
}));

import { scanReceiptPhoto } from '@/lib/api/scan';

describe('receipt parser', () => {
  afterEach(() => {
    resetReceiptParser();
    (scanReceiptPhoto as jest.Mock).mockReset();
  });

  it('defaults to the vision parser', async () => {
    expect(getReceiptParser()).toBeInstanceOf(VisionReceiptParser);
    (scanReceiptPhoto as jest.Mock).mockResolvedValue({
      ...emptyParsedReceipt(),
      restaurantName: 'Vision Grill',
    });
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(
      expect.objectContaining({ restaurantName: 'Vision Grill' }),
    );
  });

  it('returns an empty receipt when the image URI is blank', async () => {
    await expect(parseReceiptImage('  ')).resolves.toEqual(emptyParsedReceipt());
  });

  it('lets a later provider fill the review form', async () => {
    const provider: ReceiptParser = {
      parse: async () => ({
        ...emptyParsedReceipt(),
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
        throw new Error('scan down');
      },
    });
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(
      expect.objectContaining({
        restaurantName: '',
        scanError: 'unavailable',
      }),
    );
  });

  it('keeps the manual parser offline and empty', async () => {
    const placeholder = new ManualReceiptParser();
    await expect(placeholder.parse('file://receipt.jpg')).resolves.toEqual(emptyParsedReceipt());
  });
});
