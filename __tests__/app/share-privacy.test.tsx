import React from 'react';
import { Alert, Share, StyleSheet } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => {
  const React = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      React.useEffect(() => effect(), [effect]);
    },
  };
});

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ receiptId: 'r1' }),
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u1',
      display_name: 'Ada',
      username: 'ada',
      total_scans: 1,
      best_value_score: 80,
      city: 'Austin',
    },
    signOut: jest.fn(),
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
    createClientRequestId: jest.fn(() => 'client-req-1'),
  isDemoMode: jest.fn(() => false),
  isQueueableReceiptSaveFailure: jest.fn(() => false),
  queueReceiptSave: jest.fn(),
  SCAN_QUEUE_STORAGE_UNAVAILABLE: 'queue unavailable',
  saveReceipt: jest.fn(),
  fetchReceipt: jest.fn().mockResolvedValue({
    id: 'r1',
    restaurant_name: 'Taco Bell',
    total: 10,
    total_calories: 1500,
    calories_per_dollar: 150,
  }),
  fetchLineItems: jest.fn().mockResolvedValue([]),
  fetchRestaurantReviews: jest.fn().mockResolvedValue({
    reviews: [],
    summary: { count: 0, averageRating: null, capped: false },
    mine: null,
  }),
  fetchItemTagContext: jest.fn().mockResolvedValue({ tags: [], tallies: [], votes: [] }),
  fetchPriceOutlookData: jest.fn().mockResolvedValue({ history: [], medians: [] }),
  fetchReceiptRatings: jest.fn().mockResolvedValue([]),
  saveMealRating: jest.fn().mockResolvedValue({ id: 'rate-1' }),
  fetchRestaurantBitterScore: jest.fn().mockResolvedValue(null),
  fetchOwnRestaurantVerdict: jest.fn().mockResolvedValue(null),
  fetchRestaurantVerdictTally: jest.fn().mockResolvedValue({ goCount: 0, avoidCount: 0, totalCount: 0, goPct: null }),
  saveRestaurantVerdict: jest.fn(),
  createPost: jest.fn().mockResolvedValue({ id: 'p1' }),
  fetchRecentReceipts: jest.fn().mockResolvedValue([]),
  fetchRecentPosts: jest.fn().mockResolvedValue([
    {
      id: 'p1',
      caption: 'I scored 150 cal/$',
      calories_per_dollar: 150,
      created_at: '2026-12-01T00:00:00.000Z',
    },
  ]),
  fetchUserBadges: jest.fn().mockResolvedValue([]),
  updateUserProfile: jest.fn(),
  exportUserData: jest.fn().mockResolvedValue({ user: { id: 'u1' }, receipts: [], line_items: [] }),
  deliverUserDataExport: jest.fn().mockResolvedValue('downloaded'),
  isExportRateLimitError: jest.fn(() => false),
  deleteOwnAccount: jest.fn().mockResolvedValue(undefined),
  fetchBestMeals: jest.fn().mockResolvedValue([]),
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

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn(),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToBadges: jest.fn(() => jest.fn()),
  subscribeToOwnProfile: jest.fn(() => jest.fn()),
  subscribeToUserReceipts: jest.fn(() => jest.fn()),
  subscribeToPosts: jest.fn(() => jest.fn()),
  subscribeToReceiptDetail: jest.fn(() => jest.fn()),
}));

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  X: () => null,
  Share2: () => null,
  ArrowLeft: () => null,
  Camera: () => null,
  LogOut: () => null,
  Settings: () => null,
}));

import ResultsScreen from '@/app/(tabs)/results';
import HomeScreen from '@/app/(tabs)/index';
import ProfileScreen from '@/app/(tabs)/profile';
import { createPost, deleteOwnAccount, deliverUserDataExport, exportUserData, fetchRecentPosts } from '@/lib/api';
import { COLORS } from '@/constants/colors';

describe('share posts and privacy', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  it('posts a saved score before opening the share sheet', async () => {
    const screen = render(<ResultsScreen />);
    expect((await screen.findAllByText('Taco Bell')).length).toBeGreaterThan(0);

    fireEvent.press(screen.getByText('Share'));

    await waitFor(() => {
      expect(createPost).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({ receiptId: 'r1', caption: expect.stringContaining('150') })
      );
    });
    expect(Share.share).toHaveBeenCalled();
  });

  it('shows community posts on the home screen', async () => {
    const screen = render(<HomeScreen />);
    await waitFor(() => {
      expect(screen.getByText('I scored 150 cal/$')).toBeTruthy();
    });
    const score = screen.getByTestId('home-post-score');
    expect(score.props.children).toEqual(['150', ' cal/$']);
    expect(StyleSheet.flatten(score.props.style).color).toBe(COLORS.excellent);
  });

  it('leaves the score off a community post that has none', async () => {
    const posts = fetchRecentPosts as jest.Mock;
    posts.mockResolvedValue([
      { id: 'p2', caption: 'Shared a meal', created_at: '2026-12-02T00:00:00.000Z' },
    ]);
    try {
      const screen = render(<HomeScreen />);
      await waitFor(() => {
        expect(screen.getByText('Shared a meal')).toBeTruthy();
      });
      expect(screen.queryByTestId('home-post-score')).toBeNull();
    } finally {
      posts.mockResolvedValue([
        {
          id: 'p1',
          caption: 'I scored 150 cal/$',
          calories_per_dollar: 150,
          created_at: '2026-12-01T00:00:00.000Z',
        },
      ]);
    }
  });

  it('exports account data from the profile', async () => {
    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByTestId('profile-export'));
    await waitFor(() => {
      expect(exportUserData).toHaveBeenCalledWith('u1');
    });
    expect(deliverUserDataExport).toHaveBeenCalled();
    expect(await screen.findByTestId('profile-export-success')).toBeTruthy();
  });

  it('deletes the account after confirmation', async () => {
    const screen = render(<ProfileScreen />);
    fireEvent.press(screen.getByTestId('profile-delete'));

    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    buttons.find((button) => button.text === 'Delete')?.onPress?.();

    await waitFor(() => {
      expect(deleteOwnAccount).toHaveBeenCalled();
    });
  });
});
