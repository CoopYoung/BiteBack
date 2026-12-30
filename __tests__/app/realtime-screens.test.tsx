import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockUnsubscribe = jest.fn();

jest.mock('@/lib/services/realtime', () => ({
  subscribeToLeaderboard: jest.fn(() => mockUnsubscribe),
  subscribeToBadges: jest.fn(() => mockUnsubscribe),
  subscribeToOwnProfile: jest.fn(() => mockUnsubscribe),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
  fetchLeaderboard: jest.fn().mockResolvedValue([]),
  fetchScopedDinerLeaderboard: jest.fn().mockResolvedValue({ entries: [], viewerRank: null }),
  fetchScopedRestaurantLeaderboard: jest.fn().mockResolvedValue([]),
  fetchUserBadges: jest.fn().mockResolvedValue([]),
  updateUserProfile: jest.fn(),
  exportUserData: jest.fn(),
  deliverUserDataExport: jest.fn(),
  isExportRateLimitError: jest.fn(() => false),
  fetchBestMeals: jest.fn().mockResolvedValue([]),
  fetchScanStreak: jest.fn().mockResolvedValue(0),
  fetchCityProgress: jest.fn().mockResolvedValue(null),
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

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', display_name: 'Ada', username: 'ada', city: 'Austin', total_scans: 2, best_value_score: 90 },
    signOut: jest.fn(),
    refreshUser: jest.fn(),
  }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('lucide-react-native', () => ({
  Trophy: () => null,
  Medal: () => null,
  LogOut: () => null,
  Settings: () => null,
  Check: () => null,
  X: () => null,
}));

import LeaderboardScreen from '@/app/(tabs)/leaderboard';
import ProfileScreen from '@/app/(tabs)/profile';
import { fetchScopedDinerLeaderboard } from '@/lib/api';
import { subscribeToBadges, subscribeToLeaderboard, subscribeToOwnProfile } from '@/lib/services/realtime';

describe('realtime screen wiring', () => {
  beforeEach(() => {
    mockUnsubscribe.mockClear();
    (subscribeToLeaderboard as jest.Mock).mockClear();
    (subscribeToBadges as jest.Mock).mockClear();
    (subscribeToOwnProfile as jest.Mock).mockClear();
    (fetchScopedDinerLeaderboard as jest.Mock).mockClear();
  });

  it('subscribes to leaderboard updates and unsubscribes on unmount', () => {
    const screen = render(<LeaderboardScreen />);

    expect(subscribeToLeaderboard).toHaveBeenCalled();
    screen.unmount();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('subscribes to the signed-in user badges and unsubscribes on unmount', () => {
    const screen = render(<ProfileScreen />);

    expect(subscribeToBadges).toHaveBeenCalledWith('user-1', expect.any(Function));
    expect(subscribeToOwnProfile).toHaveBeenCalledWith('user-1', expect.any(Function));
    screen.unmount();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('coalesces a burst of leaderboard updates into one reload', async () => {
    const screen = render(<LeaderboardScreen />);
    await waitFor(() => {
      expect(fetchScopedDinerLeaderboard).toHaveBeenCalledTimes(1);
    });

    const pending: Array<(rows: { entries: []; viewerRank: null }) => void> = [];
    (fetchScopedDinerLeaderboard as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          pending.push(resolve);
        })
    );

    const onChange = (subscribeToLeaderboard as jest.Mock).mock.calls[0][0] as () => void;
    onChange();
    onChange();
    onChange();
    onChange();

    await waitFor(() => {
      expect(fetchScopedDinerLeaderboard).toHaveBeenCalledTimes(2);
    });

    await act(async () => {
      pending[0]?.({ entries: [], viewerRank: null });
    });
    await waitFor(() => {
      expect(fetchScopedDinerLeaderboard).toHaveBeenCalledTimes(3);
    });
    await act(async () => {
      pending[1]?.({ entries: [], viewerRank: null });
    });
    expect(fetchScopedDinerLeaderboard).toHaveBeenCalledTimes(3);

    screen.unmount();
  });

  it('loads the city board by default and switches scope, board, and week', async () => {
    const screen = render(<LeaderboardScreen />);
    await waitFor(() => {
      expect(fetchScopedDinerLeaderboard).toHaveBeenCalledWith(
        expect.objectContaining({ period: 'alltime', scope: 'city', city: 'Austin', limit: 50, offset: 0 }),
      );
    });

    fireEvent.press(screen.getByText('Weekly'));
    await waitFor(() => {
      expect(fetchScopedDinerLeaderboard).toHaveBeenCalledWith(
        expect.objectContaining({ period: 'weekly', scope: 'city' }),
      );
    });

    fireEvent.press(screen.getByText('Global'));
    await waitFor(() => {
      expect(fetchScopedDinerLeaderboard).toHaveBeenCalledWith(
        expect.objectContaining({ period: 'weekly', scope: 'global' }),
      );
    });

    fireEvent.press(screen.getByText('Restaurants'));
    await waitFor(() => {
      expect(screen.getByTestId('leaderboard-board-restaurants')).toBeTruthy();
    });

    screen.unmount();
  });
});
