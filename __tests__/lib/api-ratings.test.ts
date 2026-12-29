import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  fetchItemRatingSummaries,
  fetchReceiptRatings,
  fetchRestaurantRatingSummary,
  saveMealRating,
} from '@/lib/api';

const rating = {
  id: 'rate-1',
  user_id: 'user-1',
  receipt_id: 'r1',
  line_item_id: null,
  restaurant_key: 'taco stand',
  city_key: 'austin',
  item_key: null,
  taste: 5,
  quality: 4,
  portion: 3,
  would_order_again: true,
  note: 'Great',
  created_at: '2026-12-10T00:00:00.000Z',
  updated_at: '2026-12-10T00:00:00.000Z',
};

beforeEach(() => {
  resetSupabaseMocks();
});

describe('meal rating queries', () => {
  it('loads the owner ratings for a receipt', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: [rating], error: null });
    mockSupabase.from.mockReturnValue(builder);

    await expect(fetchReceiptRatings('r1', 'user-1')).resolves.toEqual([rating]);
    expect(mockSupabase.from).toHaveBeenCalledWith('meal_ratings');
    expect(builder.eq).toHaveBeenCalledWith('receipt_id', 'r1');
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
  });

  it('inserts a new meal rating without trusting client keys', async () => {
    const lookup = createQueryBuilder();
    lookup._setResponse({ data: null, error: null });
    const insert = createQueryBuilder();
    insert._setResponse({ data: rating, error: null });
    mockSupabase.from.mockReturnValueOnce(lookup).mockReturnValueOnce(insert);

    const saved = await saveMealRating({
      userId: 'user-1',
      receiptId: 'r1',
      taste: 5,
      quality: 4,
      portion: 3,
      wouldOrderAgain: true,
      note: 'Great',
    });

    expect(saved.id).toBe('rate-1');
    expect(insert.insert).toHaveBeenCalledWith({
      user_id: 'user-1',
      receipt_id: 'r1',
      line_item_id: null,
      taste: 5,
      quality: 4,
      portion: 3,
      would_order_again: true,
      note: 'Great',
    });
  });

  it('updates an existing rating and rejects an empty score', async () => {
    await expect(
      saveMealRating({ userId: 'user-1', receiptId: 'r1', wouldOrderAgain: true }),
    ).rejects.toThrow('rate taste, quality, or portion');

    const lookup = createQueryBuilder();
    lookup._setResponse({ data: { id: 'rate-1' }, error: null });
    const update = createQueryBuilder();
    update._setResponse({ data: { ...rating, taste: 4 }, error: null });
    mockSupabase.from.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

    const saved = await saveMealRating({
      userId: 'user-1',
      receiptId: 'r1',
      taste: 4,
    });
    expect(saved.taste).toBe(4);
    expect(update.update).toHaveBeenCalled();
  });

  it('loads restaurant and item summaries from the aggregate functions', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: [
        {
          rating_count: 2,
          avg_taste: 4.5,
          avg_quality: 4,
          avg_portion: 3.5,
          would_order_again_pct: 100,
          last_rated_at: '2026-12-11T00:00:00.000Z',
        },
      ],
      error: null,
    });
    await expect(fetchRestaurantRatingSummary('Taco Stand', 'Austin')).resolves.toEqual({
      count: 2,
      avgTaste: 4.5,
      avgQuality: 4,
      avgPortion: 3.5,
      wouldOrderAgainPct: 100,
      lastRatedAt: '2026-12-11T00:00:00.000Z',
    });
    expect(mockSupabase.rpc).toHaveBeenCalledWith('get_restaurant_rating_summary', {
      p_restaurant: 'Taco Stand',
      p_city: 'Austin',
    });

    mockSupabase.rpc.mockResolvedValueOnce({
      data: [
        {
          item_key: 'chicken taco',
          rating_count: 1,
          avg_taste: 5,
          avg_quality: 4,
          avg_portion: 4,
          would_order_again_pct: 100,
          last_rated_at: '2026-12-11T00:00:00.000Z',
        },
      ],
      error: null,
    });
    await expect(fetchItemRatingSummaries('Taco Stand', 'Austin')).resolves.toEqual([
      {
        itemKey: 'chicken taco',
        count: 1,
        avgTaste: 5,
        avgQuality: 4,
        avgPortion: 4,
        wouldOrderAgainPct: 100,
        lastRatedAt: '2026-12-11T00:00:00.000Z',
      },
    ]);
  });
});
