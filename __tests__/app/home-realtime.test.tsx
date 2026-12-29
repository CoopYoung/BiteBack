import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';

const mockRefreshUser = jest.fn();
const mockUnsubscribe = jest.fn();

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactLib.useEffect(() => effect(), [effect]);
    },
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', display_name: 'Ada', total_scans: 2, best_value_score: 90 },
    refreshUser: mockRefreshUser,
  }),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
  fetchRecentReceipts: jest.fn().mockResolvedValue([]),
  fetchRecentPosts: jest.fn().mockResolvedValue([]),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToUserReceipts: jest.fn(() => mockUnsubscribe),
  subscribeToPosts: jest.fn(() => mockUnsubscribe),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { fetchRecentPosts, fetchRecentReceipts } from '@/lib/api';
import { subscribeToPosts, subscribeToUserReceipts } from '@/lib/services/realtime';

describe('home realtime', () => {
  beforeEach(() => {
    mockRefreshUser.mockClear();
    mockUnsubscribe.mockClear();
    (fetchRecentReceipts as jest.Mock).mockClear();
    (fetchRecentPosts as jest.Mock).mockClear();
    (subscribeToUserReceipts as jest.Mock).mockClear();
    (subscribeToPosts as jest.Mock).mockClear();
  });

  it('reloads scans without a spinner when a receipt changes and drops the channel on unmount', async () => {
    const screen = render(<HomeScreen />);

    await waitFor(() => {
      expect(fetchRecentReceipts).toHaveBeenCalledTimes(1);
    });
    expect(subscribeToUserReceipts).toHaveBeenCalledWith('user-1', expect.any(Function));
    expect(subscribeToPosts).toHaveBeenCalledWith(expect.any(Function));

    const onReceipt = (subscribeToUserReceipts as jest.Mock).mock.calls[0][1] as () => void;
    onReceipt();

    await waitFor(() => {
      expect(fetchRecentReceipts).toHaveBeenCalledTimes(2);
    });
    expect(mockRefreshUser).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Failed to load recent scans')).toBeNull();

    screen.unmount();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('coalesces a burst of receipt updates into one reload', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(fetchRecentReceipts).toHaveBeenCalledTimes(1);
    });

    const pending: Array<(rows: []) => void> = [];
    (fetchRecentReceipts as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        })
    );

    const onReceipt = (subscribeToUserReceipts as jest.Mock).mock.calls[0][1] as () => void;
    onReceipt();
    onReceipt();
    onReceipt();
    onReceipt();

    await waitFor(() => {
      expect(fetchRecentReceipts).toHaveBeenCalledTimes(2);
    });
    expect(mockRefreshUser).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending[0]?.([]);
    });
    await waitFor(() => {
      expect(fetchRecentReceipts).toHaveBeenCalledTimes(3);
    });
    expect(mockRefreshUser).toHaveBeenCalledTimes(2);
    await act(async () => {
      pending[1]?.([]);
    });
    expect(fetchRecentReceipts).toHaveBeenCalledTimes(3);

    screen.unmount();
  });

  it('coalesces a burst of post updates into one reload', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(fetchRecentPosts).toHaveBeenCalledTimes(1);
    });

    const pending: Array<(rows: []) => void> = [];
    (fetchRecentPosts as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        })
    );

    const onPost = (subscribeToPosts as jest.Mock).mock.calls[0][0] as () => void;
    onPost();
    onPost();
    onPost();
    onPost();

    await waitFor(() => {
      expect(fetchRecentPosts).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      pending[0]?.([]);
    });
    await waitFor(() => {
      expect(fetchRecentPosts).toHaveBeenCalledTimes(3);
    });
    await act(async () => {
      pending[1]?.([]);
    });
    expect(fetchRecentPosts).toHaveBeenCalledTimes(3);

    screen.unmount();
  });
});
