import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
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
  fetchNotifications: jest.fn(),
  markNotificationsRead: jest.fn().mockResolvedValue(undefined),
  timeIdCursorFrom: jest.requireActual('@/lib/paging').timeIdCursorFrom,
}));

import NotificationsScreen from '@/app/(tabs)/notifications';
import { fetchNotifications, markNotificationsRead } from '@/lib/api';

describe('notifications screen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    (markNotificationsRead as jest.Mock).mockClear();
    (markNotificationsRead as jest.Mock).mockResolvedValue(undefined);
  });

  it('shows the alert, marks it read, and opens the actor', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n1',
        user_id: 'user-1',
        actor_id: 'user-2',
        kind: 'like',
        post_id: 'p1',
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'Sam',
      },
    ]);

    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sam liked your score')).toBeTruthy();
    });
    expect(markNotificationsRead).toHaveBeenCalledWith('user-1', ['n1']);

    fireEvent.press(screen.getByTestId('notification-row'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/diner', params: { userId: 'user-2' } });
  });

  it('keeps the list when marking read fails', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n1',
        user_id: 'user-1',
        actor_id: 'user-2',
        kind: 'follow',
        post_id: null,
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'Sam',
      },
    ]);
    (markNotificationsRead as jest.Mock).mockRejectedValue(new Error('offline'));

    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sam followed you')).toBeTruthy();
    });
    expect(screen.queryByText('Could not load notifications')).toBeNull();
  });

  it('opens the appeal from a hidden-content notice', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n-hide',
        user_id: 'user-1',
        actor_id: 'user-1',
        kind: 'content_hidden',
        post_id: null,
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'Ada',
        body: 'Your review of Crowd Kitchen was hidden for spam. You can appeal.',
        target_type: 'review',
        target_id: 'rev-1',
      },
    ]);

    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(
        screen.getByText('Your review of Crowd Kitchen was hidden for spam. You can appeal.'),
      ).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notification-row'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/appeal',
      params: { targetType: 'review', targetId: 'rev-1' },
    });
  });
});
