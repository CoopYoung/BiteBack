import { handleNutritionLookupRequest, type NutritionLookupDeps } from '@/lib/nutritionLookupHandler';

function deps(overrides: Partial<NutritionLookupDeps> = {}): NutritionLookupDeps {
  return {
    getEnv: (name) => (name === 'USDA_API_KEY' ? 'DEMO_KEY' : undefined),
    fetch: jest.fn(),
    getUser: jest.fn().mockResolvedValue({ id: 'user-1' }),
    readCache: jest.fn().mockResolvedValue(null),
    writeCache: jest.fn().mockResolvedValue(undefined),
    logFailure: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('nutrition-lookup handler', () => {
  it('requires a signed-in user', async () => {
    const response = await handleNutritionLookupRequest(
      new Request('http://local/nutrition', { method: 'POST', body: '{}' }),
      deps({ getUser: jest.fn().mockResolvedValue(null) }),
    );
    expect(response.status).toBe(401);
  });

  it('falls back when USDA_API_KEY is missing', async () => {
    const response = await handleNutritionLookupRequest(
      new Request('http://local/nutrition', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ name: 'taco' }),
      }),
      deps({ getEnv: () => undefined }),
    );
    expect(response.status).toBe(503);
  });

  it('maps a mocked USDA search and multiplies by quantity', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        foods: [
          {
            fdcId: 22,
            description: 'Taco, NFS',
            dataType: 'Survey (FNDDS)',
            foodNutrients: [{ nutrientName: 'Energy', nutrientNumber: '208', unitName: 'KCAL', value: 170 }],
          },
        ],
      }),
    });
    const writeCache = jest.fn().mockResolvedValue(undefined);
    const response = await handleNutritionLookupRequest(
      new Request('http://local/nutrition', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ items: [{ name: 'Chicken Taco', quantity: 2 }] }),
      }),
      deps({ fetch: fetchMock, writeCache }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      items: [
        expect.objectContaining({
          name: 'Chicken Taco',
          calories: 170,
          caloriesTotal: 340,
          fdcId: 22,
          estimated: true,
        }),
      ],
    });
    expect(writeCache).toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('DEMO_KEY');
  });

  it('returns a cached match without calling USDA', async () => {
    const fetchMock = jest.fn();
    const response = await handleNutritionLookupRequest(
      new Request('http://local/nutrition', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt' },
        body: JSON.stringify({ name: 'taco', quantity: 1 }),
      }),
      deps({
        fetch: fetchMock,
        readCache: jest.fn().mockResolvedValue({
          calories: 170,
          description: 'Taco, NFS',
          fdcId: 22,
          confidence: 'high',
          dataType: 'Survey (FNDDS)',
          estimated: true,
        }),
      }),
    );
    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
