import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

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
    user: { id: 'user-1', display_name: 'Ada', total_scans: 1, best_value_score: 80 },
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToUserReceipts: jest.fn(() => jest.fn()),
  subscribeToPosts: jest.fn(() => jest.fn()),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireMock('@/lib/services/realtime'),
  fetchRecentReceipts: jest.fn().mockResolvedValue([]),
  fetchRecentPosts: jest.fn().mockResolvedValue([]),
  fetchMyPostLikes: jest.fn().mockResolvedValue([]),
  fetchFollowing: jest.fn().mockResolvedValue([]),
  fetchUnreadNotificationCount: jest.fn().mockResolvedValue(2),
  setPostLike: jest.fn(),
  deleteOwnReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';

describe('home notifications', () => {
  it('shows the unread count', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('home-notification-count').props.children).toBe(2);
    });
  });
});
