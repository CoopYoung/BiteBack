import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockRouter = { push: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('react-native-maps', () => {
  const React = require('react') as typeof import('react');
  const { View } = require('react-native') as typeof import('react-native');
  const MapView = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement(View, { testID }, children);
  const Marker = ({ children, testID }: { children?: React.ReactNode; testID?: string }) =>
    React.createElement(View, { testID }, children);
  return { __esModule: true, default: MapView, Marker };
});

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', city: 'Austin', display_name: 'Ada' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchRestaurantSpots: jest.fn(),
  fetchCityBitterScores: jest.fn(),
  fetchNearbyRestaurants: jest.fn(),
}));

import MapScreen from '@/app/(tabs)/map';
import { fetchCityBitterScores, fetchNearbyRestaurants, fetchRestaurantSpots } from '@/lib/api';

const spots = [
  {
    restaurantName: 'Taco Stand',
    city: 'Austin',
    latitude: 30.2672,
    longitude: -97.7431,
    bestScore: 200,
    scanCount: 1,
  },
  {
    restaurantName: 'Salad Bar',
    city: 'New York',
    latitude: 40.758,
    longitude: -73.9855,
    bestScore: 30,
    scanCount: 1,
  },
];

describe('MapScreen', () => {
  beforeEach(() => {
    (fetchRestaurantSpots as jest.Mock).mockReset();
    (fetchNearbyRestaurants as jest.Mock).mockReset();
    (fetchNearbyRestaurants as jest.Mock).mockResolvedValue([]);
    (fetchCityBitterScores as jest.Mock).mockResolvedValue([
      {
        restaurantKey: 'taco stand',
        cityKey: 'austin',
        restaurantName: 'Taco Stand',
        city: 'Austin',
        itemKey: null,
        score: 82,
        rawScore: 88,
        band: 'sweet',
        bandLabel: 'Sweet deal',
        confidence: 'med',
        sampleCount: 8,
        components: {
          value: 90,
          taste: 75,
          quality: 70,
          portion: 60,
          wouldOrderAgain: 80,
          consistency: 85,
        },
      },
    ]);
    mockRouter.push.mockReset();
  });

  it('lists the profile city and shows a map when pins exist', async () => {
    (fetchRestaurantSpots as jest.Mock).mockResolvedValue(spots);
    const screen = render(<MapScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('restaurant-spot-name').props.children).toBe('Taco Stand');
    });
    expect(screen.queryByText('Salad Bar')).toBeNull();
    expect(screen.getByTestId('map-city').props.children).toBe('Austin');
    expect(screen.getByTestId('restaurant-map')).toBeTruthy();
    expect(screen.getByTestId('map-bitter-scale')).toBeTruthy();
    expect(screen.getByText('82 Sweet deal')).toBeTruthy();
    expect(screen.queryByText(/Bitter Scale/)).toBeNull();
    fireEvent.press(screen.getByTestId('restaurant-spot'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/(tabs)/restaurant',
      params: { name: 'Taco Stand', city: 'Austin' },
    });
  });

  it('shows an error and retries', async () => {
    (fetchRestaurantSpots as jest.Mock)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(spots);
    const screen = render(<MapScreen />);

    await waitFor(() => {
      expect(screen.getByText('Could not load restaurants. Check your connection and try again.')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('map-retry'));
    await waitFor(() => {
      expect(screen.getByText('Taco Stand')).toBeTruthy();
    });
  });

  it('shows actual calories per dollar for nearby restaurants', async () => {
    const Location = require('expo-location') as typeof import('expo-location');
    const { clearForegroundLocationCache } =
      require('@/lib/locationClient') as typeof import('@/lib/locationClient');
    clearForegroundLocationCache();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (fetchRestaurantSpots as jest.Mock).mockResolvedValue(spots);
    (fetchNearbyRestaurants as jest.Mock).mockResolvedValue([
      {
        restaurantKey: 'taco stand', cityKey: 'austin', restaurantName: 'Taco Stand',
        city: 'Austin', latitude: 30.2672, longitude: -97.7431, distanceKm: 0.3,
        score: 82, band: 'sweet', confidence: 'med', sampleCount: 8, signal: 'go',
      },
    ]);
    const screen = render(<MapScreen />);
    await waitFor(() => expect(screen.getByText('200 cal/$')).toBeTruthy());
    expect(screen.queryByText('82 cal/$')).toBeNull();
    screen.unmount();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined' });
    clearForegroundLocationCache();
  });

  it('shows the saved city when no nearby restaurants are found', async () => {
    const Location = require('expo-location') as typeof import('expo-location');
    const { clearForegroundLocationCache } =
      require('@/lib/locationClient') as typeof import('@/lib/locationClient');
    clearForegroundLocationCache();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (Location.reverseGeocodeAsync as jest.Mock).mockResolvedValue([{ city: 'Chicago' }]);
    (fetchRestaurantSpots as jest.Mock).mockResolvedValue(spots);
    (fetchNearbyRestaurants as jest.Mock).mockResolvedValue([]);
    const screen = render(<MapScreen />);
    await waitFor(() => expect(fetchNearbyRestaurants).toHaveBeenCalled());
    await waitFor(() => {
      expect(screen.getByTestId('map-city').props.children).toBe('Austin');
      expect(screen.getByText('Taco Stand')).toBeTruthy();
    });
    expect(screen.queryByTestId('map-error')).toBeNull();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined' });
    clearForegroundLocationCache();
  });

});
