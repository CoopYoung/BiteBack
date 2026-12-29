import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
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
}));


jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import RestaurantScreen from '@/app/(tabs)/restaurant';
import {
  fetchPriceOutlookData,
  fetchReceiptHistory,
  fetchRestaurantReviews,
  fetchRestaurantSpots,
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
});

describe('RestaurantScreen', () => {
  it('shows the crowd score, the diner visit, reviews, and the price trend', async () => {
    const screen = render(<RestaurantScreen />);

    expect(await screen.findByTestId('restaurant-page-name')).toBeTruthy();
    expect(await screen.findByText('200')).toBeTruthy();
    expect(screen.getByText('4 scored scans')).toBeTruthy();
    expect(screen.getByText('$8.00')).toBeTruthy();
    expect(screen.queryByText('$9.00')).toBeNull();
    expect(screen.getByText('No reviews yet. Be the first.')).toBeTruthy();
    expect(screen.getByText('Not enough crowd scans to predict a price yet.')).toBeTruthy();
    expect(fetchReceiptHistory).toHaveBeenCalledWith('u1', { query: 'Taco Stand', limit: 20 });
    expect(fetchPriceOutlookData).toHaveBeenCalledWith('Taco Stand', 'Austin');
  });
});
