import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'r1' }),
  useRouter: () => ({ back: jest.fn(), replace: jest.fn(), push: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      display_name: 'Ada',
      total_scans: 1,
      best_value_score: 80,
      city: 'Austin',
    },
  }),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
    createClientRequestId: jest.fn(() => 'client-req-1'),
  isDemoMode: jest.fn(() => false),
  isQueueableReceiptSaveFailure: jest.fn(() => false),
  queueReceiptSave: jest.fn(),
  SCAN_QUEUE_STORAGE_UNAVAILABLE: 'queue unavailable',
  saveReceipt: jest.fn(),
  fetchReceipt: jest.fn(),
  fetchLineItems: jest.fn(),
  fetchItemMedian: jest.fn(),
  getNutritionData: jest.fn(),
  createPost: jest.fn(),
  fetchRestaurantReviews: jest.fn(),
  saveRestaurantReview: jest.fn(),
  deleteRestaurantReview: jest.fn(),
  fetchItemTagContext: jest.fn().mockResolvedValue({ tags: [], tallies: [], votes: [] }),
  fetchPriceOutlookData: jest.fn().mockResolvedValue({ history: [], medians: [] }),
  fetchReceiptRatings: jest.fn().mockResolvedValue([]),
  saveMealRating: jest.fn().mockResolvedValue({ id: 'rate-1' }),
  fetchRestaurantBitterScore: jest.fn().mockResolvedValue(null),
  fetchOwnRestaurantVerdict: jest.fn().mockResolvedValue(null),
  fetchRestaurantVerdictTally: jest.fn().mockResolvedValue({ goCount: 0, avoidCount: 0, totalCount: 0, goPct: null }),
  saveRestaurantVerdict: jest.fn(),
  submitContentReport: jest.fn(),
}));

jest.mock('@/lib/services/receipt', () => ({
  addLineItems: jest.fn(),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToReceiptDetail: jest.fn(() => jest.fn()),
}));

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  X: () => null,
  Share2: () => null,
  ArrowLeft: () => null,
}));

import ResultsScreen from '@/app/(tabs)/results';
import { fetchLineItems, fetchReceipt, fetchRestaurantReviews, saveRestaurantReview } from '@/lib/api';

describe('ResultsScreen reviews', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    (fetchReceipt as jest.Mock).mockResolvedValue({
      id: 'r1',
      restaurant_name: 'Taco Bell',
      total: 8,
      total_calories: 800,
      calories_per_dollar: 100,
    });
    (fetchLineItems as jest.Mock).mockResolvedValue([]);
    (fetchRestaurantReviews as jest.Mock).mockResolvedValue({
      reviews: [],
      summary: { count: 0, averageRating: null, capped: false },
      mine: null,
    });
    (saveRestaurantReview as jest.Mock).mockResolvedValue({ id: 'rev-1' });
  });

  it('loads reviews for the receipt restaurant and posts one', async () => {
    const screen = render(<ResultsScreen />);

    expect(await screen.findByText('No reviews yet. Be the first.')).toBeTruthy();
    await waitFor(() => {
      expect(fetchRestaurantReviews).toHaveBeenCalledWith('Taco Bell', 'u1');
    });

    fireEvent.press(screen.getByTestId('review-star-5'));
    fireEvent.changeText(screen.getByTestId('review-body'), 'Filling');
    fireEvent.press(screen.getByTestId('review-submit'));

    await waitFor(() => {
      expect(saveRestaurantReview).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'u1',
          restaurantName: 'Taco Bell',
          city: 'Austin',
          rating: 5,
          body: 'Filling',
          displayName: 'Ada',
          receiptId: 'r1',
        })
      );
    });
  });
});
