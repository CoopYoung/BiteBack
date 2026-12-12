import React from 'react';
import { render } from '@testing-library/react-native';

const mockUnsubscribe = jest.fn();

jest.mock('@/lib/services/realtime', () => ({
  subscribeToLeaderboard: jest.fn(() => mockUnsubscribe),
  subscribeToBadges: jest.fn(() => mockUnsubscribe),
  subscribeToOwnProfile: jest.fn(() => mockUnsubscribe),
}));

jest.mock('@/lib/api', () => ({
  fetchLeaderboard: jest.fn().mockResolvedValue([]),
  fetchUserBadges: jest.fn().mockResolvedValue([]),
  updateUserProfile: jest.fn(),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', display_name: 'Ada', username: 'ada', city: 'Austin', total_scans: 2, best_value_score: 90 },
    signOut: jest.fn(),
    refreshUser: jest.fn(),
  }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn() }),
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
import { subscribeToBadges, subscribeToLeaderboard, subscribeToOwnProfile } from '@/lib/services/realtime';

describe('realtime screen wiring', () => {
  beforeEach(() => {
    mockUnsubscribe.mockClear();
    (subscribeToLeaderboard as jest.Mock).mockClear();
    (subscribeToBadges as jest.Mock).mockClear();
    (subscribeToOwnProfile as jest.Mock).mockClear();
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
});
