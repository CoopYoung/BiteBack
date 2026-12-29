import {
  caloriesForQuantity,
  isRelevantFood,
  kcalForTypicalServing,
  normalizeItemName,
  searchUsdaFood,
  searchUsdaFoodDetailed,
} from '@/lib/scanLogic/usdaLookup';

describe('USDA lookup mapping', () => {
  it('normalizes item names', () => {
    expect(normalizeItemName('  Demo   Burger ')).toBe('demo burger');
  });

  it('prefers Survey and SR Legacy over Branded', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 1,
              description: 'BRANDED BURGER',
              dataType: 'Branded',
              foodNutrients: [{ nutrientId: 1008, value: 900, unitName: 'kcal' }],
            },
            {
              fdcId: 2,
              description: 'Hamburger, NFS',
              dataType: 'Survey (FNDDS)',
              foodNutrients: [{ nutrientId: 1008, value: 540, unitName: 'kcal' }],
              servingSize: 100,
              servingSizeUnit: 'g',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const match = await searchUsdaFood('burger', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(match?.fdcId).toBe(2);
    expect(match?.kcalPerServing).toBe(540);
    expect(match?.confidence).toBe('medium');
  });

  it('falls back to Branded and multiplies by quantity', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 9,
              description: 'House sauce',
              dataType: 'Branded',
              foodNutrients: [{ nutrientName: 'Energy', value: 80, unitName: 'kcal' }],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const match = await searchUsdaFood('house sauce', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(match?.dataType).toBe('Branded');
    expect(caloriesForQuantity(match?.kcalPerServing ?? 0, 2)).toBe(160);
  });

  it('returns null when the provider fails', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response('nope', { status: 500 }));
    await expect(
      searchUsdaFood('burger', 'DEMO_KEY', { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).resolves.toBeNull();
  });

  it('rejects unrelated USDA results so unknown items stay manual', async () => {
    expect(isRelevantFood('zzqx nonexistent food 123', "Oats (Includes foods for USDA's Food Distribution Program)")).toBe(false);
    expect(isRelevantFood('burger', 'Hamburger, NFS')).toBe(true);
    expect(isRelevantFood('french fries', "APPLEBEE'S, french fries")).toBe(true);
    expect(isRelevantFood('tacos', 'Taco, NFS')).toBe(true);

    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 169705,
              description: "Oats (Includes foods for USDA's Food Distribution Program)",
              dataType: 'SR Legacy',
              foodNutrients: [{ nutrientId: 1008, value: 390, unitName: 'kcal' }],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    await expect(
      searchUsdaFood('zzqx nonexistent food 123', 'DEMO_KEY', {
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toBeNull();
  });

  it('skips an unrelated top result and keeps a later relevant one', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 1,
              description: 'Oats',
              dataType: 'Survey (FNDDS)',
              foodNutrients: [{ nutrientId: 1008, value: 390, unitName: 'kcal' }],
            },
            {
              fdcId: 2,
              description: 'Hamburger, NFS',
              dataType: 'Survey (FNDDS)',
              foodNutrients: [{ nutrientId: 1008, value: 540, unitName: 'kcal' }],
              servingSize: 100,
              servingSizeUnit: 'g',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const match = await searchUsdaFood('burger', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(match?.fdcId).toBe(2);
  });

  it('never matches picante to a truffle gift box', async () => {
    expect(isRelevantFood('5 Picante PC', '5 PC ARTISAN TRUFFLES GIFT BOX')).toBe(false);
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 11,
              description: '5 PC ARTISAN TRUFFLES GIFT BOX',
              dataType: 'Branded',
              foodNutrients: [{ nutrientId: 1008, value: 500, unitName: 'kcal' }],
            },
            {
              fdcId: 12,
              description: 'Sauce, salsa, ready-to-serve',
              dataType: 'SR Legacy',
              foodNutrients: [{ nutrientId: 1008, value: 36, unitName: 'kcal' }],
              servingSize: 28,
              servingSizeUnit: 'g',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const match = await searchUsdaFood('5 Picante PC', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(match?.description.toLowerCase()).toContain('salsa');
    expect(match?.kcalPerServing ?? 99).toBeLessThanOrEqual(30);
  });

  it('matches Bacon & Chz Taquito to a taquito or bacon-cheese item', async () => {
    expect(isRelevantFood('Bacon & Chz Taquito', 'Taquitos, beef, cheese')).toBe(true);
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 21,
              description: 'Taquitos, beef, cheese',
              dataType: 'Survey (FNDDS)',
              foodNutrients: [{ nutrientId: 1008, value: 280, unitName: 'kcal' }],
              servingSize: 85,
              servingSizeUnit: 'g',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const match = await searchUsdaFood('Bacon & Chz Taquito', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(match?.description.toLowerCase()).toMatch(/taquito/);
  });

  it('gives Sm Coke a typical cola serving around 140-200 kcal', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          foods: [
            {
              fdcId: 31,
              description: 'Soft drink, cola',
              dataType: 'Survey (FNDDS)',
              foodNutrients: [{ nutrientId: 1008, value: 42, unitName: 'kcal' }],
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const match = await searchUsdaFood('Sm Coke', 'DEMO_KEY', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(match?.kcalPerServing ?? 0).toBeGreaterThanOrEqual(140);
    expect(match?.kcalPerServing ?? 0).toBeLessThanOrEqual(200);
  });

  it('converts per-100 g Survey values using a typical portion', () => {
    expect(
      kcalForTypicalServing(269, 'Survey (FNDDS)', 'Bacon & Chz Taquito', {}),
    ).toBe(Math.round((269 * 85) / 100));
  });

  it('distinguishes a USDA rate limit from no match', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(new Response('slow down', { status: 429 }));
    await expect(
      searchUsdaFoodDetailed('burger', 'DEMO_KEY', { fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).resolves.toEqual({ ok: false, reason: 'rate_limit' });
  });
});
