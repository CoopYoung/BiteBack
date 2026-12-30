import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, isSignedIn: true }),
}));

jest.mock('@/lib/api', () => ({
  fetchUnreadNotificationCount: jest.fn().mockResolvedValue(2),
  markNotificationsRead: jest.fn().mockResolvedValue(undefined),
  refreshPushRegistration: jest.fn().mockResolvedValue(undefined),
  registerPushToken: jest.fn().mockResolvedValue('token'),
  syncPushBadge: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/lib/push', () => ({
  configurePushHandler: jest.fn(),
  pushHref: jest.fn(() => ({ pathname: '/(tabs)/notifications' })),
  readLastPushOpen: jest.fn().mockResolvedValue({
    notificationId: 'n1',
    kind: 'go_verdict',
    restaurantName: 'Taco Stand',
    city: 'Austin',
    itemName: null,
    postId: null,
    actorId: null,
    targetType: null,
    targetId: null,
  }),
  subscribePushEvents: jest.fn(() => jest.fn()),
}));

import { PushNotifications } from '@/components/PushNotifications';
import { markNotificationsRead, registerPushToken } from '@/lib/api';

describe('PushNotifications host', () => {
  it('registers the token and opens a cold-start tap', async () => {
    render(<PushNotifications />);
    await waitFor(() => {
      expect(registerPushToken).toHaveBeenCalledWith('user-1');
    });
    await waitFor(() => {
      expect(markNotificationsRead).toHaveBeenCalledWith('user-1', ['n1']);
    });
    expect(mockPush).toHaveBeenCalled();
  });
});
