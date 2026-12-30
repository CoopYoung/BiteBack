import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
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
  fetchWeekInReview: jest.fn(),
  fetchScanStreak: jest.fn().mockResolvedValue(2),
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
import { fetchWeekInReview } from '@/lib/api';

beforeEach(() => {
  (fetchWeekInReview as jest.Mock).mockReset();
});

describe('profile week in review', () => {
  it('shows spend, the combined score, and the best meal', async () => {
    (fetchWeekInReview as jest.Mock).mockResolvedValue({
      spent: 8,
      caloriesPerDollar: 200,
      receiptCount: 1,
      bestMeal: { id: 'r1', restaurantName: 'Gallery Grill', caloriesPerDollar: 200 },
    });
    const screen = render(<ProfileScreen />);

    expect(await screen.findByText('$8.00')).toBeTruthy();
    expect(screen.getByText('Gallery Grill, 200 cal/$')).toBeTruthy();
    expect(screen.getByTestId('profile-week-score')).toBeTruthy();
    expect(screen.getByTestId('profile-plan').props.children).toBe('Free plan');
    expect((await screen.findByTestId('profile-streak')).props.children).toBe('2-day streak');
  });

  it('says when the week has no scored meals', async () => {
    (fetchWeekInReview as jest.Mock).mockResolvedValue({
      spent: 0,
      caloriesPerDollar: 0,
      receiptCount: 0,
      bestMeal: null,
    });
    const screen = render(<ProfileScreen />);
    expect(await screen.findByText('No scored meals this week')).toBeTruthy();
  });
});
