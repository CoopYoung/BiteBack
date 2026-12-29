import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  useLocalSearchParams: () => ({ name: 'Taco Stand', city: 'Austin' }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada', city: 'Austin' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchRestaurantSpots: jest.fn(),
  fetchReceiptHistory: jest.fn(),
  fetchRestaurantReviews: jest.fn(),
  saveRestaurantReview: jest.fn(),
  deleteRestaurantReview: jest.fn(),
  fetchPriceOutlookData: jest.fn(),
  fetchRestaurantFavorites: jest.fn().mockResolvedValue([]),
  setRestaurantFavorite: jest.fn().mockResolvedValue(undefined),
  fetchRestaurantRatingSummary: jest.fn(),
  fetchItemRatingSummaries: jest.fn(),
  fetchRestaurantBitterScore: jest.fn(),
  fetchItemBitterScores: jest.fn(),
  fetchRestaurantSparkline: jest.fn(),
  fetchOwnRestaurantVerdict: jest.fn().mockResolvedValue(null),
  fetchRestaurantVerdictTally: jest.fn().mockResolvedValue({
    goCount: 2,
    avoidCount: 1,
    totalCount: 3,
    goPct: 67,
  }),
  saveRestaurantVerdict: jest.fn(),
}));


jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Star: () => null,
}));

import RestaurantScreen from '@/app/(tabs)/restaurant';
import {
  fetchPriceOutlookData,
  fetchReceiptHistory,
  fetchRestaurantReviews,
  fetchRestaurantSpots,
  fetchRestaurantRatingSummary,
  fetchItemRatingSummaries,
  fetchRestaurantBitterScore,
  fetchItemBitterScores,
  fetchRestaurantSparkline,
} from '@/lib/api';

const spots = [
  {
    restaurantName: 'Taco Stand',
    city: 'Austin',
    latitude: 30.26,
    longitude: -97.74,
    bestScore: 200,
    scanCount: 4,
  },
];

beforeEach(() => {
  (fetchRestaurantSpots as jest.Mock).mockResolvedValue(spots);
  (fetchReceiptHistory as jest.Mock).mockResolvedValue([
    {
      id: 'r1',
      restaurant_name: 'Taco Stand',
      total: 8,
      calories_per_dollar: 180,
      created_at: '2026-12-16T00:00:00.000Z',
    },
    {
      id: 'other',
      restaurant_name: 'Taco Stand Express',
      total: 9,
      calories_per_dollar: 40,
      created_at: '2026-12-15T00:00:00.000Z',
    },
  ]);
  (fetchRestaurantReviews as jest.Mock).mockResolvedValue({
    reviews: [],
    summary: { count: 0, averageRating: null, capped: false },
    mine: null,
  });
  (fetchPriceOutlookData as jest.Mock).mockResolvedValue({ history: [], medians: [] });
  (fetchRestaurantRatingSummary as jest.Mock).mockResolvedValue({
    count: 2,
    avgTaste: 4.5,
    avgQuality: 4,
    avgPortion: 4,
    wouldOrderAgainPct: 100,
    lastRatedAt: '2026-12-11T18:10:00.000Z',
  });
  (fetchRestaurantBitterScore as jest.Mock).mockResolvedValue({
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
  });
  (fetchItemBitterScores as jest.Mock).mockResolvedValue([]);
  (fetchRestaurantSparkline as jest.Mock).mockResolvedValue([70, 72, 74, 76, 78, 80, 81, 82]);
  (fetchItemRatingSummaries as jest.Mock).mockResolvedValue([
    {
      itemKey: 'chicken taco',
      count: 1,
      avgTaste: 5,
      avgQuality: 4,
      avgPortion: 4,
      wouldOrderAgainPct: 100,
      lastRatedAt: '2026-12-11T18:10:00.000Z',
    },
  ]);
});

describe('RestaurantScreen', () => {
  it('shows the crowd score, the diner visit, reviews, and the price trend', async () => {
    const screen = render(<RestaurantScreen />);

    expect(await screen.findByTestId('restaurant-page-name')).toBeTruthy();
    expect(await screen.findByTestId('restaurant-bitter-scale-score')).toBeTruthy();
    expect(screen.getByTestId('restaurant-bitter-scale-score').props.accessibilityLabel).toBe('82');
    expect(screen.getByTestId('restaurant-bitter-scale-band').props.children).toBe('Sweet deal');
    expect(await screen.findByTestId('restaurant-crowd-score')).toBeTruthy();
    expect(screen.getByTestId('restaurant-crowd-score').props.children).toBe('200');
    expect(screen.getByText('calories per dollar')).toBeTruthy();
    expect(screen.queryByText('Excellent Deal')).toBeNull();
    expect(screen.getByText('4 scored scans')).toBeTruthy();
    expect(screen.getByText('$8.00')).toBeTruthy();
    expect(screen.queryByText('$9.00')).toBeNull();
    expect(screen.getByText('No reviews yet. Be the first.')).toBeTruthy();
    expect(screen.getByText('Not enough crowd scans to predict a price yet.')).toBeTruthy();
    expect(screen.getByTestId('restaurant-bitter-scale')).toBeTruthy();
    expect(screen.getByTestId('restaurant-score-info')).toBeTruthy();
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    fireEvent.press(screen.getByTestId('restaurant-score-info'));
    expect(screen.getByTestId('score-info-title').props.children).toBe('How the score works');
    expect(screen.getByTestId('restaurant-bitter-sparkline')).toBeTruthy();
    expect(screen.getByText('Sweet deal')).toBeTruthy();
    expect(screen.getByTestId('restaurant-bitter-breakdown-value')).toBeTruthy();
    expect(screen.getByTestId('restaurant-rating-chips')).toBeTruthy();
    expect(await screen.findByText('2 Go, 1 Avoid, 67% Go')).toBeTruthy();
    expect(screen.getByText('Taste 4.5')).toBeTruthy();
    expect(screen.getByText('chicken taco')).toBeTruthy();
    expect(fetchReceiptHistory).toHaveBeenCalledWith('u1', { query: 'Taco Stand', limit: 20 });
    expect(fetchPriceOutlookData).toHaveBeenCalledWith('Taco Stand', 'Austin');
    fireEvent.press(screen.getByTestId('restaurant-item-chicken taco'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/dish',
      params: {
        city_key: 'austin',
        restaurant_key: 'taco stand',
        item_key: 'chicken taco',
        return_to: 'restaurant',
        return_restaurant: 'Taco Stand',
        return_city: 'Austin',
      },
    });
  });
});
