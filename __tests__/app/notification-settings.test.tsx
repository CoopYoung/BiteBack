import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockNavigate = jest.fn();
let mockFrom: string | undefined;

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), navigate: mockNavigate }),
  useLocalSearchParams: () => ({ from: mockFrom }),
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
  fetchNotificationPreferences: jest.fn(),
  setNotificationPreferences: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import NotificationSettingsScreen from '@/app/(tabs)/notification-settings';
import { fetchNotificationPreferences, setNotificationPreferences } from '@/lib/api';

const defaults = {
  user_id: 'user-1',
  likes: true,
  comments: true,
  follows: true,
  go_verdicts: true,
  bitter_trends: true,
  budget_reminders: true,
  saved_changes: true,
  updated_at: '2026-12-29T00:00:00.000Z',
};

describe('notification settings screen', () => {
  it('loads defaults and saves a turned-off category', async () => {
    (fetchNotificationPreferences as jest.Mock).mockResolvedValue(defaults);
    (setNotificationPreferences as jest.Mock).mockResolvedValue({ ...defaults, likes: false });

    const screen = render(<NotificationSettingsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('notify-pref-likes')).toBeTruthy();
    });
    expect(screen.getByText('Moderation and account security notices are always delivered.')).toBeTruthy();

    fireEvent(screen.getByTestId('notify-pref-likes'), 'valueChange', false);
    await waitFor(() => {
      expect(setNotificationPreferences).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ likes: false, comments: true }),
      );
    });
  });
  it('hides toggles after a load failure and lets the diner retry', async () => {
    (fetchNotificationPreferences as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    (fetchNotificationPreferences as jest.Mock).mockResolvedValue({ ...defaults, likes: false });
    (setNotificationPreferences as jest.Mock).mockClear();

    const screen = render(<NotificationSettingsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('notification-settings-retry')).toBeTruthy();
    });
    expect(screen.queryByTestId('notify-pref-likes')).toBeNull();
    fireEvent.press(screen.getByTestId('notification-settings-retry'));
    await waitFor(() => {
      expect(screen.getByTestId('notify-pref-likes').props.value).toBe(false);
    });
    expect(setNotificationPreferences).not.toHaveBeenCalled();
  });

  it('toggles from the whole row and returns to the screen that opened it', async () => {
    mockFrom = 'profile';
    (fetchNotificationPreferences as jest.Mock).mockResolvedValue(defaults);
    (setNotificationPreferences as jest.Mock).mockResolvedValue({ ...defaults, likes: false });

    const screen = render(<NotificationSettingsScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('notify-pref-likes-row')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('notify-pref-likes-row'));
    await waitFor(() => {
      expect(setNotificationPreferences).toHaveBeenCalledWith(
        'user-1',
        expect.objectContaining({ likes: false }),
      );
    });
    fireEvent.press(screen.getByTestId('notification-settings-back'));
    expect(mockNavigate).toHaveBeenCalledWith('/(tabs)/profile');
    mockFrom = undefined;
  });
});
