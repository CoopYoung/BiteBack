import { caloriesForQuantity, normalizeItemName, searchUsdaFood } from '@/lib/scanLogic/usdaLookup';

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
});
