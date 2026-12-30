import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => {
  const ReactNative = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactNative.useEffect(() => effect(), [effect]);
    },
  };
});

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada' },
  }),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireMock('@/lib/services/realtime'),
  fetchReceiptHistory: jest.fn(),
  deleteOwnReceipt: jest.fn().mockResolvedValue(undefined),
  fetchQueuedScans: jest.fn().mockResolvedValue([]),
  deleteQueuedScan: jest.fn().mockResolvedValue(undefined),
  retryQueuedScan: jest.fn().mockResolvedValue({ synced: [], pendingDuplicates: [], remaining: 0 }),
  dismissQueuedDuplicate: jest.fn().mockResolvedValue(undefined),
  subscribeScanQueue: jest.fn(() => jest.fn()),
  historyCursorFrom: jest.requireActual('@/lib/paging').historyCursorFrom,
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToUserReceipts: jest.fn(() => jest.fn()),
}));

import HistoryScreen from '@/app/(tabs)/history';
import { deleteOwnReceipt, fetchReceiptHistory } from '@/lib/api';

const saved = {
  id: 'r1',
  user_id: 'u1',
  restaurant_name: 'Gallery Grill',
  total: 8,
  total_calories: 1600,
  calories_per_dollar: 200,
  created_at: '2026-12-17T18:00:00.000Z',
};

const draft = {
  id: 'draft-1',
  user_id: 'u1',
  restaurant_name: 'New Receipt',
  total: 0,
  total_calories: 0,
  calories_per_dollar: 0,
  created_at: '2026-12-17T19:00:00.000Z',
};

beforeEach(() => {
  mockPush.mockClear();
  (fetchReceiptHistory as jest.Mock).mockReset();
  (deleteOwnReceipt as jest.Mock).mockClear();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('HistoryScreen', () => {
  it('lists scans and opens the one that was tapped', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([saved]);
    const screen = render(<HistoryScreen />);

    expect(await screen.findByText('Gallery Grill')).toBeTruthy();
    fireEvent.press(screen.getByTestId('history-receipt-card'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/results',
      params: { receiptId: 'r1' },
    });

    fireEvent.press(screen.getByTestId('history-compare'));
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/compare');
  });

  it('searches by the restaurant name', async () => {
    (fetchReceiptHistory as jest.Mock).mockImplementation(
      async (_userId: string, options?: { query?: string }) =>
        options?.query === 'Gallery' ? [saved] : [saved, draft],
    );
    const screen = render(<HistoryScreen />);
    await screen.findByText('Unfinished scan');

    fireEvent.changeText(screen.getByTestId('history-search'), 'Gallery%');
    fireEvent.press(screen.getByTestId('history-search-submit'));

    await waitFor(() => {
      expect(fetchReceiptHistory).toHaveBeenCalledWith('u1', {
        query: 'Gallery',
        limit: 20,
        cursor: null,
        sort: 'newest',
      });
    });
    await waitFor(() => {
      expect(screen.queryByText('Unfinished scan')).toBeNull();
      expect(screen.getByText('Gallery Grill')).toBeTruthy();
    });
  });

  it('discards an unfinished scan', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([draft]);
    const screen = render(<HistoryScreen />);
    fireEvent.press(await screen.findByTestId('history-receipt-discard'));

    const buttons = (Alert.alert as jest.Mock).mock.calls[0]?.[2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    buttons.find((button) => button.text === 'Discard')?.onPress?.();

    await waitFor(() => {
      expect(deleteOwnReceipt).toHaveBeenCalledWith('draft-1');
    });
  });

  it('asks for the next page', async () => {
    const page = Array.from({ length: 20 }, (_, index) => ({
      ...saved,
      id: `r${index}`,
      restaurant_name: `Grill ${index}`,
    }));
    (fetchReceiptHistory as jest.Mock).mockImplementation(
      async (_userId: string, options?: { cursor?: { id: string } | null }) =>
        options?.cursor ? [{ ...saved, id: 'older', restaurant_name: 'Older Grill' }] : page,
    );
    const screen = render(<HistoryScreen />);
    fireEvent.press(await screen.findByTestId('history-load-more'));

    await waitFor(() => {
      expect(fetchReceiptHistory).toHaveBeenCalledWith('u1', {
        query: '',
        limit: 20,
        cursor: {
          id: 'r19',
          createdAt: '2026-12-17T18:00:00.000Z',
          sortValue: 0,
        },
        sort: 'newest',
      });
    });
    await waitFor(() => {
      expect(screen.queryByTestId('history-load-more')).toBeNull();
    });
  });

  it('reloads from the start when the sort changes', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([saved, draft]);
    const screen = render(<HistoryScreen />);
    await screen.findByText('Gallery Grill');

    fireEvent.press(screen.getByTestId('history-sort-score'));

    await waitFor(() => {
      expect(fetchReceiptHistory).toHaveBeenCalledWith('u1', {
        query: '',
        limit: 20,
        cursor: null,
        sort: 'score',
      });
    });
  });
});
