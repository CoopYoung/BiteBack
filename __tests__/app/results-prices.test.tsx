import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'r1' }),
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', total_scans: 1, best_value_score: 80, city: 'Austin' },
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
  fetchPriceOutlookData: jest.fn(),
  fetchRestaurantReviews: jest.fn().mockResolvedValue({
    reviews: [],
    summary: { count: 0, averageRating: null, capped: false },
    mine: null,
  }),
  saveRestaurantReview: jest.fn(),
  deleteRestaurantReview: jest.fn(),
  fetchItemTagContext: jest.fn().mockResolvedValue({ tags: [], tallies: [], votes: [] }),
  createItemTag: jest.fn(),
  setItemTagVote: jest.fn(),
  fetchReceiptRatings: jest.fn().mockResolvedValue([]),
  saveMealRating: jest.fn().mockResolvedValue({ id: 'rate-1' }),
  fetchRestaurantBitterScore: jest.fn().mockResolvedValue(null),
  fetchOwnRestaurantVerdict: jest.fn().mockResolvedValue(null),
  fetchRestaurantVerdictTally: jest.fn().mockResolvedValue({ goCount: 0, avoidCount: 0, totalCount: 0, goPct: null }),
  saveRestaurantVerdict: jest.fn(),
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
import { fetchLineItems, fetchPriceOutlookData, fetchReceipt } from '@/lib/api';

describe('ResultsScreen price outlook', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    (fetchReceipt as jest.Mock).mockResolvedValue({
      id: 'r1',
      restaurant_name: 'Taco Bell',
      location_city: 'Austin',
      total: 8,
      total_calories: 800,
      calories_per_dollar: 100,
    });
    (fetchLineItems as jest.Mock).mockResolvedValue([
      { id: 'li1', receipt_id: 'r1', item_name: 'Taco', price: 3, quantity: 1 },
    ]);
    (fetchPriceOutlookData as jest.Mock).mockResolvedValue({
      history: [
        { itemName: 'taco', weekStart: '2026-11-23', averagePrice: 2, sampleCount: 2 },
        { itemName: 'taco', weekStart: '2026-11-30', averagePrice: 3, sampleCount: 2 },
      ],
      medians: [{ itemName: 'taco', averagePrice: 2.5, medianPrice: 2.5, sampleCount: 4 }],
    });
  });

  it('shows a rising outlook for the saved item', async () => {
    const screen = render(<ResultsScreen />);

    await waitFor(() => {
      expect(fetchPriceOutlookData).toHaveBeenCalledWith('Taco Bell', 'Austin');
    });
    expect(await screen.findByTestId('price-outlook-item-Taco')).toBeTruthy();
    expect(screen.getByTestId('price-outlook-summary').props.children).toContain('Trending up');
    expect(screen.getByText(/under the expected price/)).toBeTruthy();
  });

  it('keeps the receipt visible when trends fail', async () => {
    (fetchPriceOutlookData as jest.Mock).mockRejectedValue(new Error('missing table'));
    const screen = render(<ResultsScreen />);

    expect(await screen.findByText('Could not load price trends')).toBeTruthy();
    expect(screen.getAllByText('Taco Bell').length).toBeGreaterThan(0);
    expect(screen.getByText('$8.00')).toBeTruthy();
  });
});
