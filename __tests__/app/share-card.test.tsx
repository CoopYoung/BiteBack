import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      display_name: 'Ada',
      username: 'ada',
      total_scans: 1,
      best_value_score: 200,
      city: 'Austin',
    },
    signOut: jest.fn(),
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
  fetchUserBadges: jest.fn().mockResolvedValue([]),
  updateUserProfile: jest.fn(),
  exportUserData: jest.fn(),
  deliverUserDataExport: jest.fn(),
  isExportRateLimitError: jest.fn(() => false),
  deleteOwnAccount: jest.fn(),
  fetchBestMeals: jest.fn(),
  fetchScanStreak: jest.fn().mockResolvedValue(0),
  fetchRestaurantFavorites: jest.fn().mockResolvedValue([]),
  fetchDishFavorites: jest.fn().mockResolvedValue([]),
  fetchIsModerator: jest.fn().mockResolvedValue(false),
  fetchLinkedSignInMethods: jest.fn().mockResolvedValue(['email']),
  fetchWeekInReview: jest.fn().mockResolvedValue({
    spent: 0,
    caloriesPerDollar: 0,
    receiptCount: 0,
    bestMeal: null,
  }),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToBadges: jest.fn(() => jest.fn()),
  subscribeToOwnProfile: jest.fn(() => jest.fn()),
}));

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('lucide-react-native', () => ({
  LogOut: () => null,
  Settings: () => null,
  Check: () => null,
  X: () => null,
}));

import ProfileScreen from '@/app/(tabs)/profile';
import { fetchBestMeals } from '@/lib/api';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';

const meals = [{ id: 'taco', restaurantName: 'Taco Stand', score: 200 }];

describe('profile share card', () => {
  beforeEach(() => {
    (fetchBestMeals as jest.Mock).mockReset();
    (fetchBestMeals as jest.Mock).mockResolvedValue(meals);
    (captureRef as jest.Mock).mockReset();
    (captureRef as jest.Mock).mockResolvedValue('file:///card.png');
    (Sharing.shareAsync as jest.Mock).mockClear();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  it('shares a png of the best meals', async () => {
    const screen = render(<ProfileScreen />);

    await waitFor(() => {
      expect(screen.getByText('Taco Stand')).toBeTruthy();
    });

    fireEvent.press(screen.getByTestId('profile-share-card'));

    await waitFor(() => {
      expect(Sharing.shareAsync).toHaveBeenCalledWith(
        'file:///card.png',
        expect.objectContaining({ mimeType: 'image/png' })
      );
    });
  });

  it('leaves the button disabled until there is a scored meal', async () => {
    (fetchBestMeals as jest.Mock).mockResolvedValue([]);
    const screen = render(<ProfileScreen />);

    await waitFor(() => {
      expect(screen.getByText('Save a scored receipt to share a card.')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('profile-share-card'));
    expect(captureRef).not.toHaveBeenCalled();
  });
});
