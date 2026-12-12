import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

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
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', display_name: 'Ada', total_scans: 2, best_value_score: 90 },
    refreshUser: mockRefreshUser,
  }),
}));

jest.mock('@/lib/api', () => ({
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
import { fetchRecentReceipts } from '@/lib/api';
import { subscribeToPosts, subscribeToUserReceipts } from '@/lib/services/realtime';

describe('home realtime', () => {
  beforeEach(() => {
    mockRefreshUser.mockClear();
    mockUnsubscribe.mockClear();
    (fetchRecentReceipts as jest.Mock).mockClear();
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
});
