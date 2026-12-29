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

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada' },
  }),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireMock('@/lib/services/realtime'),
  fetchReceiptHistory: jest.fn().mockResolvedValue([]),
  deleteOwnReceipt: jest.fn(),
  fetchQueuedScans: jest.fn(),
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
import { deleteQueuedScan, fetchQueuedScans, retryQueuedScan } from '@/lib/api';

const pending = {
  clientRequestId: '11111111-1111-4111-8111-111111111111',
  userId: 'u1',
  draftReceiptId: 'draft-1',
  restaurantName: 'Offline Grill',
  locationCity: 'Austin',
  subtotal: 7,
  tax: 1,
  total: 8,
  totalCalories: 1600,
  receiptDate: '2026-12-28',
  imageHash: null,
  imageUri: null,
  lineItems: [{ item_name: 'Burger', price: 7, quantity: 1, calories: 1600 }],
  createdAt: '2026-12-29T18:00:00.000Z',
  attemptCount: 3,
  nextAttemptAt: 0,
  needsManualRetry: true,
  lastError: 'Failed to fetch',
  duplicateMatches: null,
  skipDuplicateCheck: false,
};

describe('HistoryScreen pending sync', () => {
  beforeEach(() => {
    (fetchQueuedScans as jest.Mock).mockResolvedValue([pending]);
    (retryQueuedScan as jest.Mock).mockClear();
    (deleteQueuedScan as jest.Mock).mockClear();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  it('shows a pending receipt with Retry and Delete', async () => {
    const screen = render(<HistoryScreen />);
    expect(await screen.findByText('Pending sync')).toBeTruthy();
    expect(screen.getByText('Offline Grill')).toBeTruthy();

    fireEvent.press(screen.getByTestId('history-pending-retry'));
    await waitFor(() => {
      expect(retryQueuedScan).toHaveBeenCalledWith('u1', pending.clientRequestId, { saveAnyway: false });
    });

    fireEvent.press(screen.getByTestId('history-pending-delete'));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0]?.[2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    buttons.find((button) => button.text === 'Delete')?.onPress?.();
    await waitFor(() => {
      expect(deleteQueuedScan).toHaveBeenCalledWith('u1', pending.clientRequestId);
    });
  });
});
