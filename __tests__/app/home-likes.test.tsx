import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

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

const post = {
  id: 'p1',
  caption: 'Shared a score',
  calories_per_dollar: 180,
  likes_count: 0,
  created_at: '2026-12-11T00:00:00.000Z',
};

jest.mock('@/lib/services/realtime', () => ({
  subscribeToUserReceipts: jest.fn(() => jest.fn()),
  subscribeToPosts: jest.fn(() => jest.fn()),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireMock('@/lib/services/realtime'),
  fetchRecentReceipts: jest.fn().mockResolvedValue([]),
  fetchRecentPosts: jest.fn(),
  fetchMyPostLikes: jest.fn(),
  setPostLike: jest.fn().mockResolvedValue(undefined),
  deleteOwnReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { fetchMyPostLikes, fetchRecentPosts, setPostLike } from '@/lib/api';

describe('home post likes', () => {
  beforeEach(() => {
    (fetchRecentPosts as jest.Mock).mockResolvedValue([post]);
    (fetchMyPostLikes as jest.Mock).mockResolvedValue([]);
    (setPostLike as jest.Mock).mockClear();
  });

  it('likes a community post and shows the new count', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('home-post-likes').props.children).toBe(0);
    });
    expect(screen.getByText('Like')).toBeTruthy();

    (fetchRecentPosts as jest.Mock).mockResolvedValue([{ ...post, likes_count: 1 }]);
    (fetchMyPostLikes as jest.Mock).mockResolvedValue(['p1']);
    fireEvent.press(screen.getByTestId('home-post-like'));

    await waitFor(() => {
      expect(setPostLike).toHaveBeenCalledWith('user-1', 'p1', true);
    });
    await waitFor(() => {
      expect(screen.getByText('Liked')).toBeTruthy();
      expect(screen.getByTestId('home-post-likes').props.children).toBe(1);
    });
  });
});
