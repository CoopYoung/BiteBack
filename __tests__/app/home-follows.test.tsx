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
  user_id: 'user-2',
  author_name: 'Sam',
  caption: 'Shared a score',
  calories_per_dollar: 180,
  likes_count: 0,
  comments_count: 0,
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
  fetchMyPostLikes: jest.fn().mockResolvedValue([]),
  fetchPostComments: jest.fn().mockResolvedValue([]),
  fetchFollowing: jest.fn().mockResolvedValue([]),
  setFollow: jest.fn().mockResolvedValue(undefined),
  createPostComment: jest.fn(),
  deleteOwnPostComment: jest.fn(),
  setPostLike: jest.fn(),
  deleteOwnReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { fetchFollowing, fetchRecentPosts, setFollow } from '@/lib/api';

describe('home follows', () => {
  beforeEach(() => {
    (fetchRecentPosts as jest.Mock).mockResolvedValue([post]);
    (fetchFollowing as jest.Mock).mockResolvedValue([]);
    (setFollow as jest.Mock).mockClear();
  });

  it('follows the author and can switch to that feed', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getAllByText('Following')).toHaveLength(1);
    });

    (fetchFollowing as jest.Mock).mockResolvedValue(['user-2']);
    fireEvent.press(screen.getByTestId('home-post-follow'));
    await waitFor(() => {
      expect(setFollow).toHaveBeenCalledWith('user-1', 'user-2', true);
    });
    await waitFor(() => {
      expect(screen.getAllByText('Following')).toHaveLength(2);
    });

    (fetchRecentPosts as jest.Mock).mockResolvedValue([]);
    fireEvent.press(screen.getByTestId('home-feed-following'));
    await waitFor(() => {
      expect(fetchRecentPosts).toHaveBeenCalledWith(5, { authorIds: ['user-2'] });
      expect(screen.getByTestId('home-feed-empty')).toBeTruthy();
    });
  });
});
