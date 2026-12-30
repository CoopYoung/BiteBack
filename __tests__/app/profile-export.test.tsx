import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada', username: 'ada', total_scans: 1, best_value_score: 200 },
    signOut: jest.fn(),
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireMock('@/lib/services/realtime'),
  fetchUserBadges: jest.fn().mockResolvedValue([]),
  updateUserProfile: jest.fn(),
  exportUserData: jest.fn(),
  deliverUserDataExport: jest.fn(),
  isExportRateLimitError: (error: unknown) =>
    error instanceof Error && error.message.includes('Too many exports'),
  deleteOwnAccount: jest.fn(),
  fetchBestMeals: jest.fn().mockResolvedValue([]),
  fetchWeekInReview: jest.fn().mockResolvedValue({
    spent: 0,
    caloriesPerDollar: 0,
    receiptCount: 0,
    bestMeal: null,
  }),
  fetchScanStreak: jest.fn().mockResolvedValue(0),
  fetchRestaurantFavorites: jest.fn().mockResolvedValue([]),
  fetchDishFavorites: jest.fn().mockResolvedValue([]),
  fetchIsModerator: jest.fn().mockResolvedValue(false),
  fetchLinkedSignInMethods: jest.fn().mockResolvedValue(['email']),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToBadges: jest.fn(() => jest.fn()),
  subscribeToOwnProfile: jest.fn(() => jest.fn()),
}));

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(false),
  shareAsync: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  LogOut: () => null,
  Settings: () => null,
  Check: () => null,
  X: () => null,
}));

import ProfileScreen from '@/app/(tabs)/profile';
import { deliverUserDataExport, exportUserData } from '@/lib/api';

describe('profile data export', () => {
  beforeEach(() => {
    (exportUserData as jest.Mock).mockReset();
    (deliverUserDataExport as jest.Mock).mockReset();
    (exportUserData as jest.Mock).mockResolvedValue({
      user: { id: 'u1', username: 'ada' },
      receipts: [],
      line_items: [],
    });
    (deliverUserDataExport as jest.Mock).mockResolvedValue('downloaded');
  });

  it('shows progress, then success, after exporting', async () => {
    let resolveExport: (value: unknown) => void = () => undefined;
    (exportUserData as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        resolveExport = resolve;
      }),
    );

    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByTestId('profile-export'));
    expect(await screen.findByTestId('profile-export-progress')).toBeTruthy();

    resolveExport({ user: { id: 'u1' }, receipts: [], line_items: [] });
    expect(await screen.findByTestId('profile-export-success')).toBeTruthy();
    expect(deliverUserDataExport).toHaveBeenCalled();
  });

  it('shows an error when the export fails', async () => {
    (exportUserData as jest.Mock).mockRejectedValue(new Error('offline'));
    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByTestId('profile-export'));
    await waitFor(() => {
      expect(screen.getByTestId('profile-export-error').props.children).toBe('Could not export your data');
    });
  });

  it('shows the daily export limit message', async () => {
    (exportUserData as jest.Mock).mockRejectedValue(
      new Error('Failed to export user data: Too many exports. Try again later.'),
    );
    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByTestId('profile-export'));
    await waitFor(() => {
      expect(screen.getByTestId('profile-export-error').props.children).toBe(
        'You can export your data 3 times a day. Try again later.',
      );
    });
  });
});
