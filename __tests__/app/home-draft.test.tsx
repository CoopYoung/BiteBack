import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => {
  const ReactNative = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactNative.useEffect(() => effect(), [effect]);
    },
  };
});

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada', total_scans: 1, best_value_score: 200 },
    refreshUser: jest.fn(),
  }),
}));

jest.mock('@/lib/api', () => ({ ...jest.requireMock('@/lib/services/realtime'),
  fetchRecentReceipts: jest.fn(),
  fetchRecentPosts: jest.fn().mockResolvedValue([]),
  deleteOwnReceipt: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/lib/services/realtime', () => ({
  subscribeToUserReceipts: jest.fn(() => jest.fn()),
  subscribeToPosts: jest.fn(() => jest.fn()),
}));

jest.mock('lucide-react-native', () => ({
  Camera: () => null,
}));

import HomeScreen from '@/app/(tabs)/index';
import { deleteOwnReceipt, fetchRecentReceipts } from '@/lib/api';

const draft = {
  id: 'draft-1',
  user_id: 'u1',
  restaurant_name: 'New Receipt',
  total: 0,
  total_calories: 0,
  calories_per_dollar: 0,
  created_at: '2026-12-17T00:00:00.000Z',
};

const saved = {
  id: 'saved-1',
  user_id: 'u1',
  restaurant_name: 'Gallery Grill',
  total: 8,
  total_calories: 1600,
  calories_per_dollar: 200,
  created_at: '2026-12-16T00:00:00.000Z',
};

describe('home unfinished drafts', () => {
  jest.setTimeout(20000);

  beforeEach(() => {
    mockPush.mockClear();
    (deleteOwnReceipt as jest.Mock).mockClear();
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
    (fetchRecentReceipts as jest.Mock).mockResolvedValue([draft, saved]);
  });

  it('marks a draft unfinished and leaves a saved receipt scored', async () => {
    const screen = render(<HomeScreen />);

    expect(await screen.findByText('Unfinished scan')).toBeTruthy();
    expect(screen.getByTestId('home-receipt-draft')).toBeTruthy();
    expect(screen.getByText('Gallery Grill')).toBeTruthy();
    expect(screen.getByText('200 cal/$')).toBeTruthy();
    expect(screen.queryByText('0 cal/$')).toBeNull();
    expect(screen.queryByText('Calories per dollar is shown as cal/$.')).toBeNull();
  });

  it('discards the draft from history', async () => {
    const screen = render(<HomeScreen />);
    expect(await screen.findByTestId('home-receipt-discard')).toBeTruthy();

    fireEvent.press(screen.getByTestId('home-receipt-discard'));
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as Array<{
      text: string;
      onPress?: () => void;
    }>;
    buttons.find((button) => button.text === 'Discard')?.onPress?.();

    await waitFor(() => {
      expect(deleteOwnReceipt).toHaveBeenCalledWith('draft-1');
    });
  });
});
