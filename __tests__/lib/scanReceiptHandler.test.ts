import { handleScanReceiptRequest, type ScanReceiptDeps } from '@/lib/scanReceiptHandler';
import { SCAN_IMAGE_MAX_BYTES } from '@/lib/scanVision';

function deps(overrides: Partial<ScanReceiptDeps> = {}): ScanReceiptDeps {
  return {
    getEnv: (name) => {
      if (name === 'VISION_API_KEY') return 'test-key';
      if (name === 'VISION_MODEL') return 'test-model';
      if (name === 'VISION_API_BASE_URL') return 'https://api.example.test/v1';
      return undefined;
    },
    fetch: jest.fn(),
    getUser: jest.fn().mockResolvedValue({ id: 'user-1' }),
    downloadOwnedImage: jest.fn(),
    consumeQuota: jest.fn().mockResolvedValue(undefined),
    logFailure: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function visionOk(body: unknown) {
  return {
    ok: true,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify(body) } }],
    }),
  } as Response;
}

describe('scan-receipt handler', () => {
  it('requires a signed-in user', async () => {
    const response = await handleScanReceiptRequest(
      new Request('http://local/scan', { method: 'POST', body: '{}' }),
      deps({ getUser: jest.fn().mockResolvedValue(null) }),
    );
    expect(response.status).toBe(401);
    const payload = await response.json();
    expect(payload.message).toBe('Please sign in again.');
    expect(JSON.stringify(payload)).not.toContain('test-key');
  });

  it('falls back when the vision secret is missing', async () => {
    const response = await handleScanReceiptRequest(
      new Request('http://local/scan', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ imageBase64: 'AAAA', mimeType: 'image/jpeg' }),
      }),
      deps({ getEnv: () => undefined }),
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({ error: 'unconfigured' }),
    );
  });

  it('maps a mocked vision response into the review shape', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      visionOk({
        isReceipt: true,
        restaurantName: 'Mock Grill',
        city: 'Austin',
        receiptDate: '2026-12-20',
        items: [{ name: 'Burger', quantity: 1, unitPrice: 9 }],
        subtotal: 9,
        tax: 1,
        tip: 0,
        total: 10,
        currency: 'USD',
      }),
    );
    const response = await handleScanReceiptRequest(
      new Request('http://local/scan', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ imageBase64: 'AAAA', mimeType: 'image/jpeg' }),
      }),
      deps({ fetch: fetchMock }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        restaurantName: 'Mock Grill',
        total: 10,
        status: 'ok',
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
    const sent = JSON.parse((fetchMock.mock.calls[0]?.[1] as { body: string }).body) as {
      model: string;
    };
    expect(sent.model).toBe('test-model');
  });

  it('rejects another diner storage path', async () => {
    const response = await handleScanReceiptRequest(
      new Request('http://local/scan', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({
          imagePath: 'other-user/receipt-1/original.jpg',
        }),
      }),
      deps(),
    );
    expect(response.status).toBe(502);
  });

  it('caps image size before calling the provider', async () => {
    const huge = 'A'.repeat(Math.ceil(((SCAN_IMAGE_MAX_BYTES + 10) * 4) / 3));
    const fetchMock = jest.fn();
    const response = await handleScanReceiptRequest(
      new Request('http://local/scan', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ imageBase64: huge, mimeType: 'image/jpeg' }),
      }),
      deps({ fetch: fetchMock }),
    );
    expect(response.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hides provider failures and logs without the image or key', async () => {
    const logFailure = jest.fn().mockResolvedValue(undefined);
    const response = await handleScanReceiptRequest(
      new Request('http://local/scan', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ imageBase64: 'AAAA', mimeType: 'image/jpeg' }),
      }),
      deps({
        fetch: jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'secret boom' }) }),
        logFailure,
      }),
    );
    const payload = await response.json();
    expect(response.status).toBe(502);
    expect(JSON.stringify(payload)).not.toContain('secret boom');
    expect(JSON.stringify(payload)).not.toContain('test-key');
    expect(logFailure).toHaveBeenCalledWith('user-1', 'scan-receipt failed');
  });
});
