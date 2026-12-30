import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: mockPush }),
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
  isExportRateLimitError: jest.fn(() => false),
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

describe('profile legal links and account deletion', () => {
  beforeEach(() => {
    mockPush.mockReset();
  });

  it('opens each legal screen from Profile', async () => {
    const screen = render(<ProfileScreen />);
    expect(await screen.findByTestId('profile-privacy')).toBeTruthy();

    fireEvent.press(screen.getByTestId('profile-notification-settings'));
    fireEvent.press(screen.getByTestId('profile-privacy'));
    fireEvent.press(screen.getByTestId('profile-terms'));
    fireEvent.press(screen.getByTestId('profile-about'));
    fireEvent.press(screen.getByTestId('profile-licenses'));

    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(tabs)/notification-settings', params: { from: 'profile' } });
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/privacy');
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/terms');
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/about');
    expect(mockPush).toHaveBeenCalledWith('/(tabs)/licenses');
  });

  it('keeps Delete Account on Profile so it is reachable in one tap', async () => {
    const screen = render(<ProfileScreen />);
    expect(await screen.findByTestId('profile-delete')).toBeTruthy();
    expect(screen.getByText('Delete Account')).toBeTruthy();
  });
});
