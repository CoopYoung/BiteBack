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
    user: { id: 'user-1', city: 'Austin' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchDiscoverCities: jest.fn(),
  fetchDiscoverLists: jest.fn(),
  searchCityRestaurants: jest.fn(),
}));

jest.mock('@/lib/shareImage', () => ({
  captureShareCard: jest.fn(),
  sharePng: jest.fn(),
  copyShareText: jest.fn(),
  DISCOVER_SHARE_CARD_ELEMENT_ID: 'discover-share-card-root',
  DISCOVER_SHARE_CARD_FILENAME: 'bite-back-go-now.png',
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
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
  };
});

import DiscoverScreen from '@/app/(tabs)/discover';
import { fetchDiscoverCities, fetchDiscoverLists, searchCityRestaurants } from '@/lib/api';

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
  });

  it('loads the diner city lists and opens a restaurant', async () => {
    const screen = render(<DiscoverScreen />);
    await waitFor(() => {
      expect(screen.getAllByText('Crowd Kitchen (sample)').length).toBeGreaterThan(0);
    });
    expect(fetchDiscoverLists).toHaveBeenCalledWith('Austin');
    expect(screen.getByTestId('discover-section-go_now')).toBeTruthy();
    fireEvent.press(screen.getAllByTestId('discover-row')[0]);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/restaurant',
      params: { name: 'Crowd Kitchen (sample)', city: 'Austin' },
    });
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
});
