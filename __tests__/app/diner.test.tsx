import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useLocalSearchParams: () => ({ userId: 'user-2' }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', display_name: 'Ada' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchDinerProfile: jest.fn(),
  fetchFollowCounts: jest.fn(),
  fetchDinerPosts: jest.fn(),
  fetchFollowing: jest.fn(),
  fetchMyBlocks: jest.fn().mockResolvedValue([]),
  setFollow: jest.fn().mockResolvedValue(undefined),
  setUserBlock: jest.fn().mockResolvedValue(undefined),
  submitContentReport: jest.fn().mockResolvedValue({}),
  timeIdCursorFrom: jest.requireActual('@/lib/paging').timeIdCursorFrom,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import DinerScreen from '@/app/(tabs)/diner';
import {
  fetchDinerPosts,
  fetchDinerProfile,
  fetchFollowCounts,
  fetchFollowing,
  fetchMyBlocks,
  setFollow,
} from '@/lib/api';

describe('diner page', () => {
  beforeEach(() => {
    (fetchDinerProfile as jest.Mock).mockResolvedValue({
      id: 'user-2',
      display_name: 'Sam',
      city: 'Austin',
      best_value_score: 120,
      total_scans: 4,
    });
    (fetchFollowCounts as jest.Mock).mockResolvedValue({ followers: 1, following: 2 });
    (fetchDinerPosts as jest.Mock).mockResolvedValue([
      {
        id: 'p1',
        user_id: 'user-2',
        caption: 'Shared a score',
        calories_per_dollar: 120,
        likes_count: 0,
        comments_count: 0,
        created_at: '2026-12-11T00:00:00.000Z',
      },
    ]);
    (fetchFollowing as jest.Mock).mockResolvedValue([]);
    (fetchMyBlocks as jest.Mock).mockResolvedValue([]);
    (setFollow as jest.Mock).mockClear();
  });

  it('shows the public card and follows the diner', async () => {
    const screen = render(<DinerScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('diner-name').props.children).toBe('Sam');
    });
    expect(screen.getByTestId('diner-city').props.children).toBe('Austin');
    expect(screen.getByTestId('diner-score').props.children).toBe('120');
    expect(screen.getByTestId('diner-follows').props.children).toEqual([1, ' followers, ', 2, ' following']);
    expect(screen.getByTestId('diner-post-score').props.children).toEqual(['120', ' cal/$']);

    (fetchFollowCounts as jest.Mock).mockResolvedValue({ followers: 2, following: 2 });
    fireEvent.press(screen.getByTestId('diner-follow'));
    await waitFor(() => {
      expect(setFollow).toHaveBeenCalledWith('user-1', 'user-2', true);
    });
    await waitFor(() => {
      expect(screen.getByText('Following')).toBeTruthy();
    });
  });

  it('lets a diner report a shared post', async () => {
    const screen = render(<DinerScreen />);
    expect(await screen.findByTestId('diner-post-report')).toBeTruthy();
  });
});
