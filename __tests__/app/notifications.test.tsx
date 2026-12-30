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
  fetchUnreadNotificationCount: jest.fn().mockResolvedValue(1),
  markNotificationsRead: jest.fn().mockResolvedValue(undefined),
  markAllNotificationsRead: jest.fn().mockResolvedValue(undefined),
  syncPushBadge: jest.fn().mockResolvedValue(undefined),
  timeIdCursorFrom: jest.requireActual('@/lib/paging').timeIdCursorFrom,
}));

jest.mock('@/lib/notificationDismissals', () => ({
  readDismissedNotificationIds: jest.fn().mockResolvedValue([]),
  writeDismissedNotificationIds: jest.fn().mockResolvedValue(undefined),
}));

import NotificationsScreen from '@/app/(tabs)/notifications';
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationsRead,
} from '@/lib/api';
import {
  readDismissedNotificationIds,
  writeDismissedNotificationIds,
} from '@/lib/notificationDismissals';

describe('notifications screen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    (markNotificationsRead as jest.Mock).mockClear();
    (markNotificationsRead as jest.Mock).mockResolvedValue(undefined);
    (markAllNotificationsRead as jest.Mock).mockClear();
    (fetchUnreadNotificationCount as jest.Mock).mockResolvedValue(1);
    (readDismissedNotificationIds as jest.Mock).mockResolvedValue([]);
    (writeDismissedNotificationIds as jest.Mock).mockClear();
    (writeDismissedNotificationIds as jest.Mock).mockResolvedValue(undefined);
  });

  it('shows grouped likes, marks the group read, and opens the receipt', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n1',
        user_id: 'user-1',
        actor_id: 'user-2',
        kind: 'like',
        post_id: 'p1',
        receipt_id: 'r1',
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'Alex',
      },
      {
        id: 'n2',
        user_id: 'user-1',
        actor_id: 'user-3',
        kind: 'like',
        post_id: 'p1',
        receipt_id: 'r1',
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'Sam',
      },
    ]);
    (fetchUnreadNotificationCount as jest.Mock).mockResolvedValue(2);

    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Alex and 1 other liked your score')).toBeTruthy();
    });
    expect(screen.getByTestId('notifications-unread-count').props.children).toBe(2);
    expect(markNotificationsRead).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId('notification-row'));
    await waitFor(() => {
      expect(markNotificationsRead).toHaveBeenCalledWith('user-1', ['n1', 'n2']);
    });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/results', params: { receiptId: 'r1' } });
  });

  it('shows a plain message when the item is gone', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n1',
        user_id: 'user-1',
        actor_id: 'user-2',
        kind: 'comment',
        post_id: null,
        post_missing: true,
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'Sam',
      },
    ]);

    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sam commented on your score')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notification-row'));
    await waitFor(() => {
      expect(screen.getByText('This item is no longer available.')).toBeTruthy();
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('marks every alert read', async () => {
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

    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sam followed you')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notifications-mark-all'));
    await waitFor(() => {
      expect(markAllNotificationsRead).toHaveBeenCalledWith('user-1');
    });
  });

  it('dismisses a notification row', async () => {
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
    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Sam followed you')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notification-dismiss'));
    await waitFor(() => {
      expect(screen.queryByText('Sam followed you')).toBeNull();
    });
    expect(markNotificationsRead).toHaveBeenCalledWith('user-1', ['n1']);
    expect(writeDismissedNotificationIds).toHaveBeenCalledWith('user-1', ['n1']);
  });

  it('keeps a dismissed notification hidden after the screen remounts', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n1',
        user_id: 'user-1',
        actor_id: 'user-2',
        kind: 'follow',
        post_id: null,
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: '2026-12-18T00:01:00.000Z',
        actor_name: 'Sam',
      },
    ]);
    (readDismissedNotificationIds as jest.Mock).mockResolvedValue(['n1']);
    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('notifications-empty')).toBeTruthy();
    });
    expect(screen.queryByText('Sam followed you')).toBeNull();
  });

  it('dismisses two notifications together and updates the unread count', async () => {
    const grouped = fetchNotifications as jest.Mock;
    const rows = [
      { id: 'n1', kind: 'follow', actor_name: 'First' },
      { id: 'n2', kind: 'comment', actor_name: 'Second' },
    ];
    grouped.mockResolvedValue(rows.map((row) => ({
      ...row,
      user_id: 'user-1',
      actor_id: 'user-2',
      post_id: null,
      created_at: '2026-12-18T00:00:00.000Z',
      read_at: null,
    })));
    (fetchUnreadNotificationCount as jest.Mock).mockResolvedValue(3);
    const screen = render(<NotificationsScreen />);
    await waitFor(() => expect(screen.getAllByTestId('notification-dismiss')).toHaveLength(2));
    const buttons = screen.getAllByTestId('notification-dismiss');
    fireEvent.press(buttons[0]);
    fireEvent.press(buttons[1]);
    await waitFor(() => expect(screen.queryAllByTestId('notification-row')).toHaveLength(0));
    expect(screen.getByTestId('notifications-unread-count').props.children).toBe(1);
  });

  it('opens notification settings', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([]);
    (fetchUnreadNotificationCount as jest.Mock).mockResolvedValue(0);
    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('notifications-settings')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notifications-settings'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/notification-settings', params: { from: 'notifications' } });
  });

  it('opens a saved dish from a dish score alert', async () => {
    (fetchNotifications as jest.Mock).mockResolvedValue([
      {
        id: 'n-dish',
        user_id: 'user-1',
        actor_id: null,
        kind: 'dish_trend',
        post_id: null,
        created_at: '2026-12-18T00:00:00.000Z',
        read_at: null,
        actor_name: 'BiteBack',
        restaurant_name: 'Crowd Kitchen',
        city: 'Austin',
        item_name: 'Chicken burrito',
        body: 'Chicken burrito at Crowd Kitchen moved to Sweet deal',
      },
    ]);
    const screen = render(<NotificationsScreen />);
    await waitFor(() => {
      expect(screen.getByText('Chicken burrito at Crowd Kitchen moved to Sweet deal')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notification-row'));
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(tabs)/dish',
        params: {
          city_key: 'Austin',
          restaurant_key: 'Crowd Kitchen',
          item_key: 'Chicken burrito',
        },
      });
    });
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
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/(tabs)/appeal',
        params: { targetType: 'review', targetId: 'rev-1' },
      });
    });
  });
});
