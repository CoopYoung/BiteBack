import '../__mocks__/supabase-module-mock';
import { createQueryBuilder, mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  deleteRestaurantReview,
  fetchRestaurantReviews,
  saveRestaurantReview,
} from '@/lib/api';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
  __esModule: true,
}));

const review = {
  id: 'rev-1',
  user_id: 'user-1',
  restaurant_name: 'Taco Bell',
  restaurant_key: 'taco bell',
  city: 'Austin',
  rating: 4,
  body: 'Solid',
  display_name: 'Ada',
  receipt_id: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
};

beforeEach(() => {
  resetSupabaseMocks();
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
  (AsyncStorage.removeItem as jest.Mock).mockResolvedValue(undefined);
});

describe('restaurant review queries', () => {
  it('loads the summary, the recent list, and the caller review', async () => {
    const ratings = createQueryBuilder();
    ratings._setResponse({ data: [{ rating: 5 }, { rating: 3 }], error: null });
    const recent = createQueryBuilder();
    recent._setResponse({ data: [review], error: null });
    const mine = createQueryBuilder();
    mine._setResponse({ data: review, error: null });
    const builders = [ratings, recent, mine];
    mockSupabase.from.mockImplementation(() => builders.shift() ?? createQueryBuilder());

    const result = await fetchRestaurantReviews(' Taco   Bell ', 'user-1');

    expect(ratings.eq).toHaveBeenCalledWith('restaurant_key', 'taco bell');
    expect(result.summary).toEqual({ count: 2, averageRating: 4, capped: false });
    expect(result.reviews).toEqual([review]);
    expect(result.mine?.id).toBe('rev-1');
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      'cache:reviews:user-1:taco bell',
      expect.any(String)
    );
  });

  it('returns a cached bundle when the query fails', async () => {
    const cached = {
      reviews: [review],
      summary: { count: 1, averageRating: 4, capped: false },
      mine: review,
    };
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(JSON.stringify(cached));
    const failing = createQueryBuilder();
    failing._setResponse({ data: null, error: { message: 'missing table' } });
    mockSupabase.from.mockReturnValue(failing);

    await expect(fetchRestaurantReviews('Taco Bell')).resolves.toEqual(cached);
  });

  it('upserts one review per user and restaurant', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: review, error: null });
    mockSupabase.from.mockReturnValue(builder);

    const saved = await saveRestaurantReview({
      userId: 'user-1',
      restaurantName: ' Taco   Bell ',
      city: 'Austin',
      rating: 4,
      body: ' Solid ',
      displayName: 'Ada',
    });

    expect(saved.id).toBe('rev-1');
    expect(builder.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: 'user-1',
        restaurant_key: 'taco bell',
        rating: 4,
        body: 'Solid',
      }),
      { onConflict: 'user_id,restaurant_key' }
    );
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('cache:reviews:user-1:taco bell');
  });

  it('rejects a rating outside 1 to 5', async () => {
    await expect(
      saveRestaurantReview({
        userId: 'user-1',
        restaurantName: 'Taco Bell',
        rating: 0,
        body: '',
        displayName: 'Ada',
      })
    ).rejects.toThrow('rating must be 1 to 5');
  });

  it('deletes only the caller review', async () => {
    const builder = createQueryBuilder();
    builder._setResponse({ data: null, error: null });
    mockSupabase.from.mockReturnValue(builder);

    await deleteRestaurantReview('rev-1', 'user-1', 'Taco Bell');

    expect(builder.delete).toHaveBeenCalled();
    expect(builder.eq).toHaveBeenCalledWith('id', 'rev-1');
    expect(builder.eq).toHaveBeenCalledWith('user_id', 'user-1');
  });
});
