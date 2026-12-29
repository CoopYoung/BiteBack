import { callVisionWithFallback, readVisionProviders } from '@/lib/scanLogic/visionClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('vision client', () => {
  it('reads provider config without a vendor lock-in', () => {
    const providers = readVisionProviders({
      VISION_API_KEY: 'k',
      VISION_MODEL: 'grok-vision',
      VISION_FALLBACK_API_KEY: 'fk',
      VISION_FALLBACK_MODEL: 'gpt-4o',
      VISION_FALLBACK_BASE_URL: 'https://api.openai.com/v1',
    });
    expect(providers.primary?.baseUrl).toBe('https://api.x.ai/v1');
    expect(providers.fallback?.model).toBe('gpt-4o');
  });

  it('returns unavailable when the primary secret is missing', async () => {
    await expect(
      callVisionWithFallback({ primary: null, fallback: null }, 'abc', 'image/jpeg'),
    ).resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('retries a 429 and then uses the fallback provider', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(429, { error: 'rate' }))
      .mockResolvedValueOnce(jsonResponse(429, { error: 'rate' }))
      .mockResolvedValueOnce(jsonResponse(429, { error: 'rate' }))
      .mockResolvedValueOnce(
        jsonResponse(200, { choices: [{ message: { content: '{"restaurantName":"Fallback Cafe"}' } }] }),
      );

    const result = await callVisionWithFallback(
      {
        primary: { baseUrl: 'https://api.x.ai/v1', model: 'grok', apiKey: 'k' },
        fallback: { baseUrl: 'https://api.openai.com/v1', model: 'gpt', apiKey: 'fk' },
      },
      'abc',
      'image/jpeg',
      { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async () => undefined, retries: 2 },
    );

    expect(result).toMatchObject({
      ok: true,
      text: '{"restaurantName":"Fallback Cafe"}',
      provider: 'fallback',
      model: 'gpt',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('does not leak a provider error body', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse(500, { error: 'secret-key-leaked' }));
    const result = await callVisionWithFallback(
      {
        primary: { baseUrl: 'https://api.x.ai/v1', model: 'grok', apiKey: 'k' },
        fallback: null,
      },
      'abc',
      'image/jpeg',
      { fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async () => undefined, retries: 0 },
    );
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('secret-key-leaked');
  });
});
