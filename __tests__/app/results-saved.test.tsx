import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'saved-1' }),
  useRouter: () => ({ back: jest.fn(), replace: mockReplace }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', total_scans: 1, best_value_score: 200, city: 'Austin', display_name: 'Ada' },
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
    createClientRequestId: jest.fn(() => 'client-req-1'),
  isDemoMode: jest.fn(() => false),
  isQueueableReceiptSaveFailure: jest.fn(() => false),
  queueReceiptSave: jest.fn(),
  SCAN_QUEUE_STORAGE_UNAVAILABLE: 'queue unavailable',
  saveReceipt: jest.fn().mockResolvedValue({ id: 'saved-1' }),
  fetchReceipt: jest.fn(),
  fetchLineItems: jest.fn(),
  fetchItemMedian: jest.fn().mockResolvedValue(null),
  getNutritionData: jest.fn().mockResolvedValue(null),
  createPost: jest.fn(),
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
  fetchPriceOutlookData: jest.fn().mockResolvedValue({ history: [], medians: [] }),
  retryReceiptPhoto: jest.fn(),
  deleteOwnReceipt: jest.fn().mockResolvedValue(undefined),
  replaceReceiptLineItems: jest.fn().mockResolvedValue([]),
  fetchReceiptRatings: jest.fn().mockResolvedValue([]),
  saveMealRating: jest.fn().mockResolvedValue({ id: 'rate-1' }),
  fetchRestaurantBitterScore: jest.fn().mockResolvedValue(null),
  fetchOwnRestaurantVerdict: jest.fn().mockResolvedValue(null),
  fetchRestaurantVerdictTally: jest.fn().mockResolvedValue({ goCount: 0, avoidCount: 0, totalCount: 0, goPct: null }),
  saveRestaurantVerdict: jest.fn(),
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
import {
  deleteOwnReceipt,
  fetchLineItems,
  fetchReceipt,
  fetchRestaurantBitterScore,
  replaceReceiptLineItems,
  saveReceipt,
} from '@/lib/api';

const savedReceipt = {
  id: 'saved-1',
  restaurant_name: 'Gallery Grill',
  subtotal: 7,
  total: 8,
  total_calories: 1600,
  calories_per_dollar: 200,
  image_url: 'user-1/saved-1/original.jpg',
};

describe('ResultsScreen saved receipt', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    mockReplace.mockClear();
    (deleteOwnReceipt as jest.Mock).mockClear();
    (saveReceipt as jest.Mock).mockClear();
    (replaceReceiptLineItems as jest.Mock).mockClear();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (Alert.alert as jest.Mock).mockClear();
    (fetchReceipt as jest.Mock).mockResolvedValue(savedReceipt);
    (fetchLineItems as jest.Mock).mockResolvedValue([
      {
        id: 'li-1',
        receipt_id: 'saved-1',
        item_name: 'Fries',
        price: 2,
        quantity: 1,
        calories: 300,
      },
    ]);
  });

  it('opens a saved receipt read-only, then edits its details and items', async () => {
    const screen = render(<ResultsScreen />);

    expect(await screen.findByTestId('results-edit')).toBeTruthy();
    expect(screen.getByTestId('results-delete')).toBeTruthy();
    expect(screen.getByText('Share')).toBeTruthy();
    expect(screen.queryByTestId('results-save')).toBeNull();
    expect(screen.getByText('1× Fries')).toBeTruthy();
    expect(await screen.findByTestId('meal-rating-card')).toBeTruthy();

    fireEvent.press(screen.getByTestId('results-edit'));

    expect(screen.getByTestId('results-restaurant').props.value).toBe('Gallery Grill');
    expect(screen.getByTestId('results-total').props.value).toBe('8');
    expect(screen.getByTestId('results-calories').props.value).toBe('1600');
    expect(screen.queryByTestId('results-discard')).toBeNull();
    expect(screen.queryByText('Share')).toBeNull();

    fireEvent.changeText(screen.getByTestId('results-restaurant'), 'Edited Grill');
    fireEvent.press(screen.getByTestId('results-edit-item-li-1'));
    expect(screen.getByTestId('results-item-price').props.value).toBe('2');
    fireEvent.changeText(screen.getByTestId('results-item-price'), '3');
    fireEvent.press(screen.getByTestId('results-add-item'));

    await waitFor(() => {
      expect(screen.getByText(/\$3\.00/)).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('results-confirm-mismatch'));
    fireEvent.press(screen.getByTestId('results-save'));

    await waitFor(() => {
      expect(saveReceipt).toHaveBeenCalledWith(
        'saved-1',
        'u1',
        expect.objectContaining({
          restaurantName: 'Edited Grill',
          total: 8,
          totalCalories: 1600,
        })
      );
    });
    expect(replaceReceiptLineItems).toHaveBeenCalledWith('saved-1', [
      expect.objectContaining({ item_name: 'Fries', price: 3, quantity: 1, calories: 300 }),
    ]);
    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Success',
        expect.stringContaining('Receipt saved'),
        expect.any(Array)
      );
    });
  });

  it('stays on the form when the item save fails', async () => {
    (replaceReceiptLineItems as jest.Mock).mockRejectedValueOnce(new Error('Failed to save line items'));
    const screen = render(<ResultsScreen />);
    await screen.findByTestId('results-edit');
    fireEvent.press(screen.getByTestId('results-edit'));
    fireEvent.press(screen.getByTestId('results-confirm-mismatch'));
    fireEvent.press(screen.getByTestId('results-save'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith(
        'Receipt saved',
        'The total was saved, but the items were not. Stay here and save again to retry.',
        undefined
      );
    });
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByTestId('results-save')).toBeTruthy();
  });

  it('shows the Bitter Scale as the main figure and calories per dollar underneath', async () => {
    (fetchRestaurantBitterScore as jest.Mock).mockResolvedValueOnce({
      restaurantKey: 'gallery grill',
      cityKey: 'austin',
      restaurantName: 'Gallery Grill',
      city: 'Austin',
      itemKey: null,
      score: 42,
      rawScore: 44,
      band: 'meh',
      bandLabel: 'Meh',
      confidence: 'low',
      sampleCount: 2,
      components: {
        value: 90,
        taste: 40,
        quality: 40,
        portion: 40,
        wouldOrderAgain: 40,
        consistency: 40,
      },
    });
    const screen = render(<ResultsScreen />);

    expect(await screen.findByTestId('results-bitter-scale-score')).toBeTruthy();
    expect(screen.getByTestId('results-bitter-scale-score').props.accessibilityLabel).toBe('42');
    expect(screen.getByTestId('results-bitter-scale-band').props.children).toBe('Meh');
    expect(screen.getByTestId('results-cal-per-dollar').props.children).toBe('200');
    expect(screen.getByText('calories per dollar')).toBeTruthy();
    expect(screen.queryByText('Excellent Deal')).toBeNull();
    expect(screen.queryByText('Value Score')).toBeNull();
  });

  it('deletes a saved receipt after confirmation', async () => {
    const screen = render(<ResultsScreen />);
    await screen.findByTestId('results-delete');
    fireEvent.press(screen.getByTestId('results-delete'));

    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    expect(buttons.map((button) => button.text)).toEqual(['Cancel', 'Delete']);
    buttons.find((button) => button.text === 'Delete')?.onPress?.();

    await waitFor(() => {
      expect(deleteOwnReceipt).toHaveBeenCalledWith('saved-1');
    });
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });
});
