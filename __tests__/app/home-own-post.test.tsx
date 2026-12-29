import React from 'react';
import { RefreshControl } from 'react-native';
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

jest.mock('@/lib/alert', () => ({
  showAlert: jest.fn((_title: string, _message?: string, buttons?: { style?: string; onPress?: () => void }[]) => {
    buttons?.find((button) => button.style === 'destructive')?.onPress?.();
  }),
}));

const post = {
  id: 'p1',
  user_id: 'user-1',
  author_name: 'Ada',
  caption: 'Shared a score',
  calories_per_dollar: 180,
  likes_count: 1,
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
  deleteOwnPost: jest.fn().mockResolvedValue(undefined),
  setFollow: jest.fn(),
  createPostComment: jest.fn(),
  deleteOwnPostComment: jest.fn(),
  setPostLike: jest.fn(),
  deleteOwnReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { deleteOwnPost, fetchRecentPosts } from '@/lib/api';

describe('own community posts', () => {
  beforeEach(() => {
    (fetchRecentPosts as jest.Mock).mockResolvedValue([post]);
    (deleteOwnPost as jest.Mock).mockClear();
  });

  it('deletes the diner post after confirmation', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('home-post-delete')).toBeTruthy();
    });

    (fetchRecentPosts as jest.Mock).mockResolvedValue([]);
    fireEvent.press(screen.getByTestId('home-post-delete'));
    await waitFor(() => {
      expect(deleteOwnPost).toHaveBeenCalledWith('user-1', 'p1');
    });
    await waitFor(() => {
      expect(screen.getByTestId('home-feed-empty-everyone')).toBeTruthy();
    });
  });

  it('reloads the feed when the list is pulled', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.UNSAFE_getByType(RefreshControl)).toBeTruthy();
    });
    (fetchRecentPosts as jest.Mock).mockClear();
    screen.UNSAFE_getByType(RefreshControl).props.onRefresh();
    await waitFor(() => {
      expect(fetchRecentPosts).toHaveBeenCalled();
    });
  });
});
