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
  fetchPostComments: jest.fn(),
  createPostComment: jest.fn(),
  deleteOwnPostComment: jest.fn(),
  setPostLike: jest.fn(),
  deleteOwnReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { createPostComment, fetchPostComments, fetchRecentPosts } from '@/lib/api';

describe('home post comments', () => {
  beforeEach(() => {
    (fetchRecentPosts as jest.Mock).mockResolvedValue([post]);
    (fetchPostComments as jest.Mock).mockResolvedValue([]);
    (createPostComment as jest.Mock).mockResolvedValue({
      id: 'c1',
      post_id: 'p1',
      user_id: 'user-1',
      body: 'Worth it',
      display_name: 'Ada',
      created_at: '2026-12-17T00:00:00.000Z',
    });
  });

  it('shows the author and posts a comment', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('home-post-author').props.children).toBe('Sam');
    });

    fireEvent.press(screen.getByTestId('home-post-comments'));
    await waitFor(() => {
      expect(screen.getByTestId('home-comments-empty')).toBeTruthy();
    });

    (fetchPostComments as jest.Mock).mockResolvedValue([
      {
        id: 'c1',
        post_id: 'p1',
        user_id: 'user-1',
        body: 'Worth it',
        display_name: 'Ada',
        created_at: '2026-12-17T00:00:00.000Z',
      },
    ]);
    (fetchRecentPosts as jest.Mock).mockResolvedValue([{ ...post, comments_count: 1 }]);
    fireEvent.changeText(screen.getByTestId('home-comment-input'), 'Worth it');
    fireEvent.press(screen.getByTestId('home-comment-send'));

    await waitFor(() => {
      expect(createPostComment).toHaveBeenCalledWith('user-1', 'p1', 'Worth it');
    });
    await waitFor(() => {
      expect(screen.getByTestId('home-post-comment-count').props.children).toBe(1);
      expect(screen.getByTestId('home-comment').props.children).toEqual(
        expect.arrayContaining(['Worth it'])
      );
    });
  });
});
