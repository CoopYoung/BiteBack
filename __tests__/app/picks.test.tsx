import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', city: 'Austin', is_premium: false },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchRestaurantSpots: jest.fn(),
  fetchScannedRestaurantNames: jest.fn(),
  fetchCityProgress: jest.fn().mockResolvedValue(null),
  fetchBestMeals: jest.fn().mockResolvedValue([]),
  fetchScanStreak: jest.fn().mockResolvedValue(0),
}));

jest.mock('@/lib/cityInvite', () => ({
  shareCityInvite: jest.fn().mockResolvedValue('copied'),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import PicksScreen from '@/app/(tabs)/picks';
import { fetchRestaurantSpots, fetchScannedRestaurantNames } from '@/lib/api';

describe('crowd picks screen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    (fetchScannedRestaurantNames as jest.Mock).mockResolvedValue(['Taco Bell']);
    (fetchRestaurantSpots as jest.Mock).mockResolvedValue([
      { restaurantName: 'Taco Bell', city: 'Austin', latitude: null, longitude: null, bestScore: 90, scanCount: 2 },
      { restaurantName: 'Curry House', city: 'Austin', latitude: null, longitude: null, bestScore: 200, scanCount: 3 },
      { restaurantName: 'Noodle Bar', city: 'Austin', latitude: null, longitude: null, bestScore: 160, scanCount: 1 },
      { restaurantName: 'Pizza Place', city: 'Austin', latitude: null, longitude: null, bestScore: 40, scanCount: 1 },
      { restaurantName: 'Burger Joint', city: 'Austin', latitude: null, longitude: null, bestScore: 70, scanCount: 1 },
    ]);
  });

  it('shows three free picks and opens the restaurant', async () => {
    const screen = render(<PicksScreen />);
    await waitFor(() => {
      expect(screen.getAllByTestId('picks-row')).toHaveLength(3);
    });
    expect(screen.queryByText('Taco Bell')).toBeNull();
    expect(screen.getByText('Free plan shows up to 3.')).toBeTruthy();
    expect(screen.getAllByTestId('picks-score')[0]?.props.children).toEqual(['200', ' cal/$']);

    fireEvent.press(screen.getAllByTestId('picks-row')[0]);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/restaurant',
      params: { name: 'Curry House' },
    });
  });
});
