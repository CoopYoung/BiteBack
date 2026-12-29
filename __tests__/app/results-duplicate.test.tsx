import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'draft-2', imageUri: 'file://photo.jpg' }),
  useRouter: () => ({ back: jest.fn(), replace: mockReplace, push: mockPush }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', total_scans: 1, best_value_score: 80, city: 'Austin' },
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/api', () => ({
    createClientRequestId: jest.fn(() => 'client-req-1'),
  isDemoMode: jest.fn(() => false),
  isQueueableReceiptSaveFailure: jest.fn(() => false),
  queueReceiptSave: jest.fn(),
  SCAN_QUEUE_STORAGE_UNAVAILABLE: 'queue unavailable',
  saveReceipt: jest.fn().mockResolvedValue({ id: 'draft-2' }),
  fetchReceipt: jest.fn().mockResolvedValue({
    id: 'draft-2',
    created_at: '2026-12-29T18:00:00.000Z',
    location_city: 'Austin',
    image_hash: 'abc123',
    total: 0,
  }),
  fetchLineItems: jest.fn(),
  fetchItemMedian: jest.fn().mockResolvedValue(null),
  getNutritionData: jest.fn().mockResolvedValue(null),
  createPost: jest.fn(),
  fetchRestaurantReviews: jest.fn(),
  saveRestaurantReview: jest.fn(),
  deleteRestaurantReview: jest.fn(),
  fetchItemTagContext: jest.fn(),
  createItemTag: jest.fn(),
  setItemTagVote: jest.fn(),
  fetchPriceOutlookData: jest.fn().mockResolvedValue({ history: [], medians: [] }),
  retryReceiptPhoto: jest.fn(),
  deleteOwnReceipt: jest.fn(),
  replaceReceiptLineItems: jest.fn().mockResolvedValue([]),
  findPossibleDuplicateReceipts: jest.fn(),
  hashReceiptImage: jest.fn().mockResolvedValue('abc123'),
  subscribeToReceiptDetail: jest.fn(() => jest.fn()),
  fetchReceiptRatings: jest.fn().mockResolvedValue([]),
  saveMealRating: jest.fn().mockResolvedValue({ id: 'rate-1' }),
  fetchRestaurantBitterScore: jest.fn().mockResolvedValue(null),
  fetchOwnRestaurantVerdict: jest.fn().mockResolvedValue(null),
  fetchRestaurantVerdictTally: jest.fn().mockResolvedValue({ goCount: 0, avoidCount: 0, totalCount: 0, goPct: null }),
  saveRestaurantVerdict: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  X: () => null,
  Share2: () => null,
  ArrowLeft: () => null,
}));

import ResultsScreen from '@/app/(tabs)/results';
import { findPossibleDuplicateReceipts, saveReceipt } from '@/lib/api';

describe('ResultsScreen duplicate warning', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    mockReplace.mockClear();
    mockPush.mockClear();
    (saveReceipt as jest.Mock).mockClear();
    (findPossibleDuplicateReceipts as jest.Mock).mockReset();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  async function fillAndSave(screen: ReturnType<typeof render>) {
    fireEvent.changeText(screen.getByTestId('results-restaurant'), 'Gallery Grill');
    fireEvent.changeText(screen.getByTestId('results-subtotal'), '7');
    fireEvent.changeText(screen.getByTestId('results-total'), '8');
    fireEvent.changeText(screen.getByTestId('results-calories'), '1600');
    fireEvent.press(screen.getByTestId('results-save'));
  }

  it('warns before saving a matching receipt and can open the existing one', async () => {
    (findPossibleDuplicateReceipts as jest.Mock).mockResolvedValue([
      {
        id: 'saved-1',
        created_at: '2026-12-29T12:00:00.000Z',
        total: 8,
        restaurant_name: 'Gallery Grill',
        matched_rule: 'both',
      },
    ]);

    const screen = render(<ResultsScreen />);
    await fillAndSave(screen);

    expect(await screen.findByTestId('results-duplicate-warning')).toBeTruthy();
    expect(screen.getByText('Looks like you already saved this receipt')).toBeTruthy();
    expect(screen.getByTestId('results-duplicate-restaurant').props.children).toBe('Gallery Grill');
    expect(saveReceipt).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('results-duplicate-view'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/results',
      params: { receiptId: 'saved-1' },
    });

    fireEvent.press(screen.getByTestId('results-duplicate-cancel'));
    await waitFor(() => {
      expect(screen.queryByTestId('results-duplicate-warning')).toBeNull();
    });
    expect(saveReceipt).not.toHaveBeenCalled();
  });

  it('saves anyway after the warning', async () => {
    (findPossibleDuplicateReceipts as jest.Mock).mockResolvedValue([
      {
        id: 'saved-1',
        created_at: '2026-12-29T12:00:00.000Z',
        total: 8,
        restaurant_name: 'Gallery Grill',
        matched_rule: 'details',
      },
    ]);

    const screen = render(<ResultsScreen />);
    await fillAndSave(screen);
    await screen.findByTestId('results-duplicate-save-anyway');
    fireEvent.press(screen.getByTestId('results-duplicate-save-anyway'));

    await waitFor(() => {
      expect(saveReceipt).toHaveBeenCalledWith(
        'draft-2',
        'u1',
        expect.objectContaining({ restaurantName: 'Gallery Grill', total: 8 }),
      );
    });
  });

  it('saves without a warning when the duplicate check fails', async () => {
    (findPossibleDuplicateReceipts as jest.Mock).mockRejectedValue(new Error('offline'));

    const screen = render(<ResultsScreen />);
    await fillAndSave(screen);

    await waitFor(() => {
      expect(saveReceipt).toHaveBeenCalled();
    });
    expect(screen.queryByTestId('results-duplicate-warning')).toBeNull();
  });
});
