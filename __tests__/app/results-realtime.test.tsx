import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';

const mockUnsubscribe = jest.fn();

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
  subscribeToReceiptDetail: jest.fn(() => mockUnsubscribe),
}));

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  X: () => null,
  Share2: () => null,
  ArrowLeft: () => null,
}));

import ResultsScreen from '@/app/(tabs)/results';
import { fetchLineItems, fetchReceipt } from '@/lib/api';
import { subscribeToReceiptDetail } from '@/lib/services/realtime';

describe('receipt detail realtime', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    mockUnsubscribe.mockClear();
    (subscribeToReceiptDetail as jest.Mock).mockClear();
    (fetchReceipt as jest.Mock).mockClear();
    (fetchLineItems as jest.Mock).mockClear();
    (fetchReceipt as jest.Mock).mockResolvedValue({
      id: 'r1',
      restaurant_name: 'Taco Bell',
      total: 8,
      total_calories: 800,
      calories_per_dollar: 100,
    });
    (fetchLineItems as jest.Mock).mockResolvedValue([]);
  });

  it('reloads the open receipt when it changes and unsubscribes', async () => {
    const screen = render(<ResultsScreen />);

    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(1);
    });
    expect(subscribeToReceiptDetail).toHaveBeenCalledWith('r1', expect.any(Function));

    const onChange = (subscribeToReceiptDetail as jest.Mock).mock.calls[0][1] as () => void;
    onChange();

    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(2);
    });
    expect(screen.getAllByText('Taco Bell').length).toBeGreaterThan(0);

    screen.unmount();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('keeps saved items when a silent line-item reload fails', async () => {
    (fetchLineItems as jest.Mock).mockReset();
    (fetchLineItems as jest.Mock)
      .mockResolvedValueOnce([
        { id: 'li-1', receipt_id: 'r1', item_name: 'Taco', price: 3, quantity: 1 },
      ])
      .mockRejectedValue(new Error('network'));

    const screen = render(<ResultsScreen />);
    expect(await screen.findByText(/1×/)).toBeTruthy();

    const onChange = (subscribeToReceiptDetail as jest.Mock).mock.calls[0][1] as () => void;
    onChange();

    await waitFor(() => {
      expect((fetchLineItems as jest.Mock).mock.calls.length).toBeGreaterThan(1);
    });
    expect(screen.getByText(/1×/)).toBeTruthy();
    expect(screen.queryByText('Could not load line items')).toBeNull();
  });

  it('clears the spinner when a live update arrives during the first load', async () => {
    const receipt = {
      id: 'r1',
      restaurant_name: 'Taco Bell',
      total: 8,
      total_calories: 800,
      calories_per_dollar: 100,
    };
    const pending: Array<(value: typeof receipt) => void> = [];
    (fetchReceipt as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        })
    );

    const screen = render(<ResultsScreen />);
    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText('Taco Bell')).toBeNull();

    const onChange = (subscribeToReceiptDetail as jest.Mock).mock.calls[0][1] as () => void;
    onChange();

    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      pending[0]?.(receipt);
      await Promise.resolve();
    });
    expect(screen.queryByText('Taco Bell')).toBeNull();

    await act(async () => {
      pending[1]?.(receipt);
    });
    expect((await screen.findAllByText('Taco Bell')).length).toBeGreaterThan(0);
  });

  it('reloads once for a burst of live receipt updates', async () => {
    const receipt = {
      id: 'r1',
      restaurant_name: 'Taco Bell',
      total: 8,
      total_calories: 800,
      calories_per_dollar: 100,
    };
    const pending: Array<(value: typeof receipt) => void> = [];
    (fetchReceipt as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        })
    );

    const screen = render(<ResultsScreen />);
    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(1);
    });

    const onChange = (subscribeToReceiptDetail as jest.Mock).mock.calls[0][1] as () => void;
    onChange();
    onChange();
    onChange();
    onChange();
    onChange();

    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(2);
    });
    expect(fetchReceipt).toHaveBeenCalledTimes(2);

    await act(async () => {
      pending.forEach((resolve) => resolve(receipt));
    });
    expect((await screen.findAllByText('Taco Bell')).length).toBeGreaterThan(0);

    await waitFor(() => {
      expect(fetchReceipt).toHaveBeenCalledTimes(3);
    });
    await act(async () => {
      pending[2]?.(receipt);
    });
    expect(fetchReceipt).toHaveBeenCalledTimes(3);
  });
});
