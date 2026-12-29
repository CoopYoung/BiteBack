import {
  ManualReceiptParser,
  UnconfiguredOcrReceiptParser,
  emptyParsedReceipt,
  getReceiptParser,
  parseReceiptImage,
  resetReceiptParser,
  setReceiptParser,
  type ReceiptParser,
} from '@/lib/receiptParser';

describe('receipt parser', () => {
  afterEach(() => {
    resetReceiptParser();
  });

  it('defaults to manual entry and returns an empty receipt', async () => {
    expect(getReceiptParser()).toBeInstanceOf(ManualReceiptParser);
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(emptyParsedReceipt());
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
        throw new Error('ocr down');
      },
    });
    await expect(parseReceiptImage('file://receipt.jpg')).resolves.toEqual(emptyParsedReceipt());
  });

  it('keeps the OCR placeholder offline and empty', async () => {
    const placeholder = new UnconfiguredOcrReceiptParser();
    await expect(placeholder.parse('file://receipt.jpg')).resolves.toEqual(emptyParsedReceipt());
  });
});
