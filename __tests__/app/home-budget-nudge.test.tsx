import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactLib.useEffect(() => effect(), [effect]);
    },
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', display_name: 'Ada', total_scans: 1, best_value_score: 80 },
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToUserReceipts: jest.fn(() => jest.fn()),
  subscribeToPosts: jest.fn(() => jest.fn()),
}));

jest.mock('@/lib/api', () => ({
  ...jest.requireMock('@/lib/services/realtime'),
  fetchRecentReceipts: jest.fn().mockResolvedValue([]),
  fetchRecentPosts: jest.fn().mockResolvedValue([]),
  fetchMyPostLikes: jest.fn().mockResolvedValue([]),
  fetchFollowing: jest.fn().mockResolvedValue([]),
  fetchUnreadNotificationCount: jest.fn().mockResolvedValue(0),
  fetchMyMonthlyInsights: jest.fn(),
  deleteOwnReceipt: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { fetchMyMonthlyInsights } from '@/lib/api';

describe('home budget nudge', () => {
  it('shows a banner when projected spend exceeds the budget', async () => {
    (fetchMyMonthlyInsights as jest.Mock).mockResolvedValue({
      month: '2026-12-01',
      timeZone: 'UTC',
      budget: 50,
      spent: 40,
      projectedSpend: 80,
      daysElapsed: 10,
      daysInMonth: 31,
      receiptCount: 2,
      avgCaloriesPerDollar: 80,
      avgBitterScale: 50,
      savedVsMedian: 0,
      topMeals: [],
    });

    const screen = render(<HomeScreen />);
    expect(await screen.findByTestId('home-budget-nudge')).toBeTruthy();
    expect(screen.getByTestId('home-insights')).toBeTruthy();
  });

  it('hides the banner when there is no budget', async () => {
    (fetchMyMonthlyInsights as jest.Mock).mockResolvedValue({
      month: '2026-12-01',
      timeZone: 'UTC',
      budget: null,
      spent: 40,
      projectedSpend: 80,
      daysElapsed: 10,
      daysInMonth: 31,
      receiptCount: 2,
      avgCaloriesPerDollar: 80,
      avgBitterScale: 50,
      savedVsMedian: 0,
      topMeals: [],
    });

    const screen = render(<HomeScreen />);
    expect(await screen.findByTestId('home-insights')).toBeTruthy();
    expect(screen.queryByTestId('home-budget-nudge')).toBeNull();
  });
});
