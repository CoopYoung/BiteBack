import {
  SCAN_ITEM_MAX,
  clientSafeScanError,
  decodeBase64ByteLength,
  extractJsonObject,
  mapVisionReceipt,
  readVisionMessageContent,
  validateVisionReceipt,
  visionChatCompletionsUrl,
} from '@/lib/scanVision';

describe('scan vision schema', () => {
  it('extracts JSON from a fenced model response', () => {
    expect(extractJsonObject('```json\n{"isReceipt":true,"restaurantName":"Grill"}\n```')).toEqual({
      isReceipt: true,
      restaurantName: 'Grill',
    });
  });

  it('maps a valid receipt into the review-form shape', () => {
    const parsed = validateVisionReceipt({
      isReceipt: true,
      restaurantName: 'Taco Stand',
      city: 'Austin',
      receiptDate: '2026-12-28',
      items: [{ name: 'Taco', quantity: 2, unitPrice: 3.5 }],
      subtotal: 7,
      tax: 0.58,
      tip: 1,
      total: 8.58,
      currency: 'usd',
    });
    expect(mapVisionReceipt(parsed)).toEqual(
      expect.objectContaining({
        restaurantName: 'Taco Stand',
        city: 'Austin',
        date: '2026-12-28',
        total: 8.58,
        status: 'ok',
        items: [expect.objectContaining({ name: 'Taco', quantity: 2, price: 3.5, calories: null })],
      }),
    );
  });

  it('rejects a non-receipt payload', () => {
    expect(() => validateVisionReceipt({ isReceipt: false, items: [] })).toThrow('not_receipt');
  });

  it('caps the item count and clamps money', () => {
    const items = Array.from({ length: SCAN_ITEM_MAX + 5 }, (_, index) => ({
      name: `Item ${index}`,
      quantity: 200,
      unitPrice: -4,
    }));
    const parsed = validateVisionReceipt({
      isReceipt: true,
      restaurantName: 'Cap Cafe',
      items,
      total: 999999,
    });
    expect(parsed.items).toHaveLength(SCAN_ITEM_MAX);
    expect(parsed.items[0]?.quantity).toBe(99);
    expect(parsed.items[0]?.unitPrice).toBe(0);
    expect(parsed.total).toBe(100000);
  });

  it('drops an impossible calendar date', () => {
    const parsed = validateVisionReceipt({
      isReceipt: true,
      restaurantName: 'Date Cafe',
      receiptDate: '2026-02-31',
      total: 4,
    });
    expect(parsed.receiptDate).toBeNull();
  });

  it('reads chat-completions text and builds the provider URL', () => {
    expect(
      readVisionMessageContent({
        choices: [{ message: { content: '{"isReceipt":true}' } }],
      }),
    ).toBe('{"isReceipt":true}');
    expect(visionChatCompletionsUrl('https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
  });

  it('never puts a provider error in the client message', () => {
    expect(clientSafeScanError('failed').message).not.toMatch(/api key|openai|x\.ai/i);
    expect(decodeBase64ByteLength('AAAA')).toBe(3);
  });
});
