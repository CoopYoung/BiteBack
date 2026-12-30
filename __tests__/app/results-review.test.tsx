import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'draft-review', imageUri: 'file://photo.jpg' }),
  useRouter: () => ({ back: jest.fn(), replace: mockReplace, push: jest.fn() }),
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
  saveReceipt: jest.fn().mockResolvedValue({ id: 'draft-review' }),
  updateDraftReceipt: jest.fn().mockResolvedValue(undefined),
  parseReceiptImage: jest.fn().mockResolvedValue({
    restaurantName: '',
    city: '',
    date: null,
    items: [],
    subtotal: null,
    tax: null,
    tip: null,
    total: null,
    rawText: '',
  }),
  fetchReceipt: jest.fn().mockResolvedValue({
    id: 'draft-review',
    created_at: '2026-12-29T18:00:00.000Z',
    location_city: 'Austin',
    total: 0,
  }),
  fetchLineItems: jest.fn().mockResolvedValue([]),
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
  findPossibleDuplicateReceipts: jest.fn().mockResolvedValue([]),
  hashReceiptImage: jest.fn().mockResolvedValue(null),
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
import { findPossibleDuplicateReceipts, parseReceiptImage, replaceReceiptLineItems, saveReceipt } from '@/lib/api';

describe('ResultsScreen review', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    mockReplace.mockClear();
    (saveReceipt as jest.Mock).mockClear();
    (replaceReceiptLineItems as jest.Mock).mockClear();
    (findPossibleDuplicateReceipts as jest.Mock).mockReset();
    (findPossibleDuplicateReceipts as jest.Mock).mockResolvedValue([]);
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  async function addBurger(screen: ReturnType<typeof render>) {
    fireEvent.changeText(screen.getByTestId('results-item-name'), 'Burger');
    fireEvent.changeText(screen.getByTestId('results-item-price'), '7');
    fireEvent.changeText(screen.getByTestId('results-item-quantity'), '1');
    fireEvent.changeText(screen.getByTestId('results-item-calories'), '800');
    fireEvent.press(screen.getByTestId('results-add-item'));
    await waitFor(() => {
      expect(screen.getByText('1× Burger')).toBeTruthy();
    });
  }

  it('edits, adds, and removes a line item on the review form', async () => {
    const screen = render(<ResultsScreen />);
    expect(await screen.findByText('Review receipt')).toBeTruthy();
    expect(screen.getByTestId('results-review-banner')).toBeTruthy();

    await addBurger(screen);
    fireEvent.press(screen.getByTestId('results-edit-item-item-1'));
    fireEvent.changeText(screen.getByTestId('results-item-name'), 'Gallery Burger');
    fireEvent.press(screen.getByTestId('results-add-item'));
    await waitFor(() => {
      expect(screen.getByText('1× Gallery Burger')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('results-remove-item-1'));
    await waitFor(() => {
      expect(screen.queryByText('1× Gallery Burger')).toBeNull();
    });
  });

  it('shows a mismatch hint and can use the computed total', async () => {
    const screen = render(<ResultsScreen />);
    await addBurger(screen);
    fireEvent.changeText(screen.getByTestId('results-tax'), '1');
    fireEvent.changeText(screen.getByTestId('results-tip'), '1');
    fireEvent.changeText(screen.getByTestId('results-total'), '8');

    expect(await screen.findByTestId('results-mismatch-hint')).toBeTruthy();
    fireEvent.press(screen.getByTestId('results-use-computed-total'));
    await waitFor(() => {
      expect(screen.getByTestId('results-total').props.value).toBe('9');
    });
    expect(screen.queryByTestId('results-mismatch-hint')).toBeNull();
  });

  it('confirms corrected values and checks duplicates first', async () => {
    const screen = render(<ResultsScreen />);
    await addBurger(screen);
    fireEvent.changeText(screen.getByTestId('results-restaurant'), 'Corrected Grill');
    fireEvent.changeText(screen.getByTestId('results-city'), 'Dallas');
    fireEvent.changeText(screen.getByTestId('results-tax'), '1');
    fireEvent.changeText(screen.getByTestId('results-total'), '8');
    fireEvent.changeText(screen.getByTestId('results-calories'), '800');
    fireEvent.press(screen.getByTestId('results-save'));

    await waitFor(() => {
      expect(findPossibleDuplicateReceipts).toHaveBeenCalledWith(
        expect.objectContaining({
          restaurantName: 'Corrected Grill',
          city: 'Dallas',
          total: 8,
        }),
      );
    });
    await waitFor(() => {
      expect(saveReceipt).toHaveBeenCalledWith(
        'draft-review',
        'u1',
        expect.objectContaining({
          restaurantName: 'Corrected Grill',
          locationCity: 'Dallas',
          tax: 1,
          total: 8,
        }),
      );
    });
    expect(replaceReceiptLineItems).toHaveBeenCalled();
  });

  it('asks the diner to confirm a date the scan could not verify', async () => {
    (parseReceiptImage as jest.Mock).mockResolvedValueOnce({
      restaurantName: 'Whataburger',
      city: 'Callaway',
      date: '2023-02-04',
      dateNeedsConfirm: true,
      items: [{ name: 'Taco', price: 3, quantity: 1, calories: 300 }],
      subtotal: 3,
      tax: 0,
      tip: 0,
      total: 3,
      rawText: '',
    });
    const screen = render(<ResultsScreen />);
    expect(await screen.findByTestId('results-date-check')).toBeTruthy();
    (Alert.alert as jest.Mock).mockClear();
    fireEvent.changeText(screen.getByTestId('results-calories'), '300');
    fireEvent.press(screen.getByTestId('results-save'));
    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith('Error', 'Check the date before saving.', undefined);
    });
    expect(saveReceipt).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('results-confirm-date'));
    fireEvent.press(screen.getByTestId('results-save'));
    await waitFor(() => {
      expect(saveReceipt).toHaveBeenCalled();
    });
  });
});
