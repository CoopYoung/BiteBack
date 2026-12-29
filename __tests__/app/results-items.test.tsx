import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'r1', imageUri: 'file://photo.jpg' }),
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', total_scans: 1, best_value_score: 80, city: 'Austin' },
  }),
}));

jest.mock('@/lib/api', () => ({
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
  subscribeToReceiptDetail: jest.fn(() => jest.fn()),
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

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  X: () => null,
  Share2: () => null,
  ArrowLeft: () => null,
}));

import ResultsScreen from '@/app/(tabs)/results';
import { fetchItemMedian, getNutritionData } from '@/lib/api';

describe('ResultsScreen line items', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    (getNutritionData as jest.Mock).mockResolvedValue({ calories: 550 });
    (fetchItemMedian as jest.Mock).mockResolvedValue({
      average_price: 5.49,
      sample_count: 3,
    });
  });

  it('adds an item and fills total calories from the catalog match', async () => {
    const screen = render(<ResultsScreen />);

    fireEvent.changeText(screen.getByTestId('results-item-name'), 'Big Mac');
    fireEvent.changeText(screen.getByTestId('results-item-price'), '5.99');
    fireEvent.press(screen.getByTestId('results-add-item'));

    await waitFor(() => {
      expect(screen.getByText('1× Big Mac')).toBeTruthy();
    });
    expect(screen.getByText('Matched')).toBeTruthy();
    expect(screen.getByLabelText('Matched from the food catalog')).toBeTruthy();
    expect(screen.queryByText(/Matched 550 cal each/)).toBeNull();
    expect(screen.getByText(/Typical price \$5\.49/)).toBeTruthy();
    expect(screen.getByTestId('results-calories').props.value).toBe('550');
  });
});
