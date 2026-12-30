import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush, setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', city: 'Austin' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchDiscoverCities: jest.fn(),
  fetchDiscoverLists: jest.fn(),
  fetchFriendsGoPicks: jest.fn(),
  fetchFollowing: jest.fn(),
  searchCityRestaurants: jest.fn(),
  searchCityDishes: jest.fn(),
  fetchNearbyRestaurants: jest.fn(),
}));

jest.mock('@/lib/shareImage', () => ({
  captureShareCard: jest.fn(),
  sharePng: jest.fn(),
  copyShareText: jest.fn(),
  DISCOVER_SHARE_CARD_ELEMENT_ID: 'discover-share-card-root',
  DISCOVER_SHARE_CARD_FILENAME: 'biteback-go-now.png',
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  MapPin: () => null,
  Users: () => null,
}));

jest.mock('react-native-svg', () => {
  const ReactLib = require('react') as typeof import('react');
  const { View } = require('react-native') as typeof import('react-native');
  return {
    __esModule: true,
    default: ({ children }: { children?: React.ReactNode }) =>
      ReactLib.createElement(View, null, children),
    Svg: ({ children }: { children?: React.ReactNode }) =>
      ReactLib.createElement(View, null, children),
    Rect: () => null,
    Circle: () => null,
    Path: () => null,
    Defs: ({ children }: { children?: React.ReactNode }) =>
      ReactLib.createElement(View, null, children),
    LinearGradient: ({ children }: { children?: React.ReactNode }) =>
      ReactLib.createElement(View, null, children),
    Stop: () => null,
    G: ({ children }: { children?: React.ReactNode }) =>
      ReactLib.createElement(View, null, children),
  };
});

import DiscoverScreen from '@/app/(tabs)/discover';
import { fetchDiscoverCities, fetchDiscoverLists, fetchFollowing, fetchFriendsGoPicks, fetchNearbyRestaurants, searchCityDishes, searchCityRestaurants } from '@/lib/api';

const crowd = {
  restaurantKey: 'crowd kitchen (sample)',
  cityKey: 'austin',
  restaurantName: 'Crowd Kitchen (sample)',
  city: 'Austin',
  score: 88,
  band: 'sweet' as const,
  confidence: 'med' as const,
  sampleCount: 8,
  reviewCount: 2,
  scoreDelta: null,
  sparkline: [80, 82, 84, 85, 86, 87, 88, 88],
};

describe('Discover screen', () => {
  beforeEach(() => {
    mockPush.mockClear();
    (fetchDiscoverCities as jest.Mock).mockResolvedValue([
      { cityKey: 'austin', city: 'Austin' },
      { cityKey: 'chicago', city: 'Chicago' },
    ]);
    (fetchDiscoverLists as jest.Mock).mockResolvedValue({
      go_now: [crowd],
      hidden_gems: [],
      slipping: [],
      avoid: [],
    });
    (searchCityRestaurants as jest.Mock).mockResolvedValue([crowd]);
    (searchCityDishes as jest.Mock).mockResolvedValue([
      {
        itemKey: 'chicken burrito (sample)',
        itemName: 'Chicken burrito (sample)',
        restaurantKey: 'crowd kitchen (sample)',
        restaurantName: 'Crowd Kitchen (sample)',
        cityKey: 'austin',
        city: 'Austin',
        typicalPrice: 8.5,
        typicalCalories: 920,
        caloriesPerDollar: 108.2,
        score: 81,
        band: 'sweet',
        bandLabel: 'Sweet deal',
        confidence: 'med',
        sampleCount: 6,
        lastSeenAt: '2026-12-20T00:00:00.000Z',
        rankBucket: 1,
        sortValue: 81,
      },
    ]);
    (fetchFollowing as jest.Mock).mockResolvedValue(['friend-1']);
    (fetchNearbyRestaurants as jest.Mock).mockResolvedValue([
      {
        restaurantKey: 'crowd kitchen (sample)',
        cityKey: 'austin',
        restaurantName: 'Crowd Kitchen (sample)',
        city: 'Austin',
        latitude: 30.27,
        longitude: -97.74,
        distanceKm: 0.3,
        score: 88,
        band: 'sweet',
        confidence: 'med',
        sampleCount: 8,
        signal: 'go',
      },
    ]);
    (fetchFriendsGoPicks as jest.Mock).mockImplementation(async (city: string) => {
      if (city !== 'Austin') return [];
      return [
        {
          restaurantKey: 'crowd kitchen (sample)',
          cityKey: 'austin',
          restaurantName: 'Crowd Kitchen (sample)',
          city: 'Austin',
          goCount: 1,
          latestAt: '2026-12-20T00:00:00.000Z',
        },
      ];
    });
  });

  it('loads the diner city lists and opens a restaurant', async () => {
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getAllByText('Crowd Kitchen (sample)').length).toBeGreaterThan(0);
    });
    expect(fetchDiscoverLists).toHaveBeenCalledWith('Austin');
    expect(screen.getByTestId('discover-section-go_now')).toBeTruthy();
    expect(screen.getByTestId('discover-score-label').props.children).not.toBe('Bitter Scale');
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.getByTestId('discover-section-friends')).toBeTruthy();
    expect(screen.getByTestId('discover-friends-row')).toBeTruthy();
    fireEvent.press(screen.getAllByTestId('discover-row')[0]);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/restaurant',
      params: { name: 'Crowd Kitchen (sample)', city: 'Austin' },
    });
  });

  it('searches dishes from the Discover switch and opens the dish page', async () => {
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-search-mode-dishes')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('discover-search-mode-dishes'));
    fireEvent.changeText(screen.getByTestId('discover-search'), 'burrito');
    await waitFor(() => {
      expect(searchCityDishes).toHaveBeenCalledWith(
        'Austin',
        'burrito',
        expect.objectContaining({ sort: 'bitter' }),
      );
    });
    expect(screen.getByText('Chicken burrito (sample)')).toBeTruthy();
    expect(screen.getByTestId('discover-dish-score')).toBeTruthy();
    fireEvent.press(screen.getByTestId('discover-dish-row'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/dish',
      params: {
        city_key: 'austin',
        restaurant_key: 'crowd kitchen (sample)',
        item_key: 'chicken burrito (sample)',
        return_to: 'discover',
      },
    });
    fireEvent.press(screen.getByTestId('discover-search-mode-restaurants'));
    fireEvent.changeText(screen.getByTestId('discover-search'), 'Crowd');
    await waitFor(() => {
      expect(searchCityRestaurants).toHaveBeenCalled();
    });
  });

  it('retries a failed dish search instead of reloading the lists', async () => {
    (searchCityDishes as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-search-mode-dishes')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('discover-search-mode-dishes'));
    fireEvent.changeText(screen.getByTestId('discover-search'), 'burrito');
    await waitFor(() => {
      expect(screen.getByText('Could not search dishes')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('discover-retry'));
    await waitFor(() => {
      expect(screen.getByText('Chicken burrito (sample)')).toBeTruthy();
    });
    expect(screen.queryByText('Could not search dishes')).toBeNull();
  });

  it('searches restaurants in the selected city', async () => {
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-search')).toBeTruthy();
    });
    fireEvent.changeText(screen.getByTestId('discover-search'), 'Crowd');
    await waitFor(() => {
      expect(searchCityRestaurants).toHaveBeenCalledWith(
        'Austin',
        'Crowd',
        expect.objectContaining({ offset: 0 }),
      );
    });
  });

  it('ignores stale restaurant search responses', async () => {
    let resolveFirst: (rows: unknown[]) => void = () => undefined;
    const first = new Promise((resolve) => {
      resolveFirst = resolve;
    });
    (searchCityRestaurants as jest.Mock)
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce([
        { ...crowd, restaurantKey: 'quiet gem', restaurantName: 'Quiet Gem' },
      ]);

    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-section-go_now')).toBeTruthy();
    });
    fireEvent.changeText(screen.getByTestId('discover-search'), 'C');
    fireEvent.changeText(screen.getByTestId('discover-search'), 'Quiet');
    await waitFor(() => {
      expect(screen.getByText('Quiet Gem')).toBeTruthy();
    });
    await act(async () => {
      resolveFirst([crowd]);
      await first;
    });
    expect(screen.getByText('Quiet Gem')).toBeTruthy();
    expect(screen.queryByText('Crowd Kitchen (sample)')).toBeNull();
  });

  it('ignores a stale city load after switching cities', async () => {
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-city-chicago')).toBeTruthy();
    });

    const empty = { go_now: [], hidden_gems: [], slipping: [], avoid: [] };
    let resolveAustin: (value: unknown) => void = () => undefined;
    const austin = new Promise((resolve) => {
      resolveAustin = resolve;
    });
    (fetchDiscoverLists as jest.Mock)
      .mockImplementation(async (city: string) => {
        if (city === 'Austin') return austin;
        return {
          ...empty,
          go_now: [{ ...crowd, cityKey: 'chicago', restaurantKey: 'deep dish', restaurantName: 'Chicago Place' }],
        };
      });

    fireEvent.press(screen.getByTestId('discover-city-chicago'));
    await waitFor(() => {
      expect(screen.getAllByText('Chicago Place').length).toBeGreaterThan(0);
    });
    fireEvent.press(screen.getByTestId('discover-city-austin'));
    await waitFor(() => {
      expect(fetchDiscoverLists).toHaveBeenLastCalledWith('Austin');
    });
    fireEvent.press(screen.getByTestId('discover-city-chicago'));
    await waitFor(() => {
      expect(screen.getAllByText('Chicago Place').length).toBeGreaterThan(0);
    });
    await act(async () => {
      resolveAustin({ ...empty, go_now: [crowd] });
      await austin;
    });
    expect(screen.getAllByText('Chicago Place').length).toBeGreaterThan(0);
    expect(screen.queryByText('Crowd Kitchen (sample)')).toBeNull();
  });

  it('keeps friends picks when the follow lookup fails', async () => {
    (fetchFollowing as jest.Mock).mockRejectedValue(new Error('offline'));
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-friends-row')).toBeTruthy();
    });
    expect(screen.queryByText('No follows yet')).toBeNull();
  });

  it('shows global picks from an empty city', async () => {
    (fetchDiscoverLists as jest.Mock).mockImplementation(async (city: string) => ({
      go_now: city ? [] : [crowd],
      hidden_gems: [],
      slipping: [],
      avoid: [],
    }));
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-empty-data')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('discover-empty-data-cta'));
    await waitFor(() => {
      expect(screen.getAllByText('Crowd Kitchen (sample)').length).toBeGreaterThan(0);
    });
    expect(fetchDiscoverLists).toHaveBeenLastCalledWith('');
    expect(screen.queryByTestId('discover-empty-data')).toBeNull();
  });

  it('shows a Near me rationale before asking for location', async () => {
    const Location = require('expo-location') as typeof import('expo-location');
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'undetermined',
      granted: false,
    });
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('discover-near-me')).toBeTruthy();
    });
    fireEvent.press(screen.getByTestId('discover-near-me'));
    await waitFor(() => {
      expect(screen.getByTestId('location-rationale')).toBeTruthy();
    });
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId('location-allow'));
    await waitFor(() => {
      expect(screen.getByTestId('discover-nearby-row')).toBeTruthy();
    });
    expect(screen.getByTestId('discover-nearby-distance')).toBeTruthy();
  });

  it.each(['denied', 'undetermined', 'unavailable'])(
    'keeps the saved city list when permission is %s',
    async (status) => {
      const Location = require('expo-location') as typeof import('expo-location');
      const { clearForegroundLocationCache } =
        require('@/lib/locationClient') as typeof import('@/lib/locationClient');
      clearForegroundLocationCache();
      (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status });
      const screen = render(<DiscoverScreen />);
      await waitFor(() => expect(screen.getByTestId('discover-section-go_now')).toBeTruthy());
      fireEvent.press(screen.getByTestId('discover-near-me'));
      await waitFor(() => expect(screen.getByTestId('location-rationale')).toBeTruthy());
      expect(screen.getByTestId('discover-section-go_now')).toBeTruthy();
      expect(screen.queryByTestId('discover-empty-nearby')).toBeNull();
      expect(JSON.stringify(screen.getByTestId('discover-city-label').props.children)).toContain('Austin');
    },
  );

  it('retries the nearby request after it fails', async () => {
    const Location = require('expo-location') as typeof import('expo-location');
    const { clearForegroundLocationCache } =
      require('@/lib/locationClient') as typeof import('@/lib/locationClient');
    clearForegroundLocationCache();
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (fetchNearbyRestaurants as jest.Mock)
      .mockClear()
      .mockRejectedValueOnce(new Error('offline'));
    const screen = render(<DiscoverScreen />);
    await waitFor(() => expect(screen.getByTestId('discover-section-go_now')).toBeTruthy());
    fireEvent.press(screen.getByTestId('discover-near-me'));
    await waitFor(() => expect(screen.getByText('Could not load nearby restaurants')).toBeTruthy());
    fireEvent.press(screen.getByTestId('discover-retry'));
    await waitFor(() => expect(screen.getByTestId('discover-nearby-row')).toBeTruthy());
    expect(fetchNearbyRestaurants).toHaveBeenCalledTimes(2);
    clearForegroundLocationCache();
  });

});
