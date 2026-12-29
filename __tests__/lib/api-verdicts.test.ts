import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  fetchFriendsGoPicks,
  fetchOwnRestaurantVerdict,
  fetchRestaurantVerdictTally,
  saveRestaurantVerdict,
} from '@/lib/api';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
  __esModule: true,
}));

describe('verdict API', () => {
  beforeEach(() => {
    resetSupabaseMocks();
  });

  it('loads the diner verdict for a restaurant key', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({
      data: {
        id: 'v1',
        user_id: 'u1',
        receipt_id: 'r1',
        verdict: 'go',
        caption: 'Yes',
        restaurant_key: 'taco stand',
        city_key: 'austin',
        restaurant_name: 'Taco Stand',
        city: 'Austin',
        hidden_at: null,
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
      },
      error: null,
    });
    mockSupabase.from.mockReturnValue(builder);

    await expect(fetchOwnRestaurantVerdict('u1', 'Taco Stand', 'Austin')).resolves.toMatchObject({
      id: 'v1',
      verdict: 'go',
    });
    await expect(fetchOwnRestaurantVerdict('', 'Taco Stand', 'Austin')).resolves.toBeNull();
    expect(builder.eq).toHaveBeenCalledWith('restaurant_key', 'taco stand');
    expect(builder.eq).toHaveBeenCalledWith('city_key', 'austin');
  });

  it('inserts a verdict and lets the database derive keys', async () => {
    const lookup = createQueryBuilder();
    lookup._setResponse({ data: null, error: null });
    const insert = createQueryBuilder();
    insert._setResponse({
      data: {
        id: 'v2',
        user_id: 'u1',
        receipt_id: 'r1',
        verdict: 'avoid',
        caption: null,
        restaurant_key: 'taco stand',
        city_key: 'austin',
        restaurant_name: 'Taco Stand',
        city: 'Austin',
        hidden_at: null,
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
      },
      error: null,
    });
    mockSupabase.from
      .mockReturnValueOnce(lookup)
      .mockReturnValueOnce(lookup)
      .mockReturnValueOnce(insert);

    await expect(
      saveRestaurantVerdict({
        userId: 'u1',
        verdict: 'avoid',
        receiptId: 'r1',
        restaurantName: 'Taco Stand',
        city: 'Austin',
      }),
    ).resolves.toMatchObject({ id: 'v2', verdict: 'avoid' });
    expect(insert.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'u1',
        receipt_id: 'r1',
        verdict: 'avoid',
      }),
    );
  });

  it('reads the tally RPC', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [{ go_count: 2, avoid_count: 2, total_count: 4, go_pct: 50 }],
      error: null,
    });
    await expect(fetchRestaurantVerdictTally('Taco Stand', 'Austin')).resolves.toEqual({
      goCount: 2,
      avoidCount: 2,
      totalCount: 4,
      goPct: 50,
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_restaurant_verdict_tally', {
      p_restaurant: 'Taco Stand',
      p_city: 'Austin',
    });
  });

  it('rejects a verdict that is not Go or Avoid', async () => {
    await expect(
      saveRestaurantVerdict({
        userId: 'u1',
        verdict: 'maybe' as 'go',
        restaurantName: 'Taco Stand',
      }),
    ).rejects.toThrow(/pick Go or Avoid/);
  });

  it('updates an existing verdict', async () => {
    const lookup = createQueryBuilder();
    lookup._setResponse({
      data: {
        id: 'v1',
        user_id: 'u1',
        receipt_id: null,
        verdict: 'go',
        caption: 'Yes',
        restaurant_key: 'taco stand',
        city_key: 'austin',
        restaurant_name: 'Taco Stand',
        city: 'Austin',
        hidden_at: null,
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
      },
      error: null,
    });
    const update = createQueryBuilder();
    update._setResponse({
      data: {
        id: 'v1',
        user_id: 'u1',
        receipt_id: null,
        verdict: 'avoid',
        caption: 'No',
        restaurant_key: 'taco stand',
        city_key: 'austin',
        restaurant_name: 'Taco Stand',
        city: 'Austin',
        hidden_at: null,
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-21T00:00:00.000Z',
      },
      error: null,
    });
    mockSupabase.from.mockReturnValueOnce(lookup).mockReturnValueOnce(update);
    await expect(
      saveRestaurantVerdict({
        userId: 'u1',
        verdict: 'avoid',
        note: 'No',
        restaurantName: 'Taco Stand',
        city: 'Austin',
      }),
    ).resolves.toMatchObject({ id: 'v1', verdict: 'avoid' });
  });

  it('returns an empty tally for a short restaurant name', async () => {
    await expect(fetchRestaurantVerdictTally('A')).resolves.toEqual({
      goCount: 0,
      avoidCount: 0,
      totalCount: 0,
      goPct: null,
    });
  });

  it('reads friends Go picks', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          restaurant_key: 'taco stand',
          city_key: 'austin',
          restaurant_name: 'Taco Stand',
          city: 'Austin',
          go_count: 2,
          latest_at: '2026-12-20T00:00:00.000Z',
        },
      ],
      error: null,
    });
    await expect(fetchFriendsGoPicks('Austin')).resolves.toEqual([
      {
        restaurantKey: 'taco stand',
        cityKey: 'austin',
        restaurantName: 'Taco Stand',
        city: 'Austin',
        goCount: 2,
        latestAt: '2026-12-20T00:00:00.000Z',
      },
    ]);
  });
});
