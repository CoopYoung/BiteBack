import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'draft-1' }),
  useRouter: () => ({ back: jest.fn(), replace: mockReplace }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', total_scans: 1, best_value_score: 80, city: 'Austin' },
    refreshUser: jest.fn(),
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
  fetchItemTagContext: jest.fn(),
  createItemTag: jest.fn(),
  setItemTagVote: jest.fn(),
  fetchPriceOutlookData: jest.fn(),
  retryReceiptPhoto: jest.fn(),
  deleteOwnReceipt: jest.fn().mockResolvedValue(undefined),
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
import { deleteOwnReceipt, fetchReceipt } from '@/lib/api';

describe('ResultsScreen unfinished draft', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    mockReplace.mockClear();
    (deleteOwnReceipt as jest.Mock).mockClear();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (fetchReceipt as jest.Mock).mockResolvedValue({
      id: 'draft-1',
      restaurant_name: 'New Receipt',
      subtotal: 0,
      total: 0,
      total_calories: 0,
      calories_per_dollar: 0,
      image_url: 'user-1/draft-1/original.jpg',
    });
  });

  it('opens the draft in edit mode and discard deletes it', async () => {
    const screen = render(<ResultsScreen />);

    expect(await screen.findByText('Review receipt')).toBeTruthy();
    expect(screen.getByTestId('results-draft-banner')).toBeTruthy();
    expect(screen.getByTestId('results-restaurant').props.value).toBe('');
    expect(screen.getByTestId('results-save')).toBeTruthy();
    expect(screen.queryByText('Share')).toBeNull();

    fireEvent.press(screen.getByTestId('results-discard'));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    buttons.find((button) => button.text === 'Discard')?.onPress?.();

    await waitFor(() => {
      expect(deleteOwnReceipt).toHaveBeenCalledWith('draft-1');
    });
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });
});
