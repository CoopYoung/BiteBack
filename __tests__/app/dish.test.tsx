import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockBack = jest.fn();

let mockRestaurant = 'crowd kitchen (sample)';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush }),
  useLocalSearchParams: () => ({
    city_key: 'austin',
    restaurant_key: mockRestaurant,
    item_key: 'chicken burrito (sample)',
  }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', city: 'Austin' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchDishDetail: jest.fn(),
  fetchRestaurantFavorites: jest.fn().mockResolvedValue([]),
  setRestaurantFavorite: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
}));

import DishScreen from '@/app/(tabs)/dish';
import { fetchDishDetail } from '@/lib/api';

const detail = {
  itemKey: 'chicken burrito (sample)',
  itemName: 'Chicken burrito (sample)',
  restaurantKey: 'crowd kitchen (sample)',
  restaurantName: 'Crowd Kitchen (sample)',
  cityKey: 'austin',
  city: 'Austin',
  typicalPrice: 8.5,
  typicalCalories: 920,
  priceMin: 8.5,
  priceMax: 9,
  caloriesMin: 920,
  caloriesMax: 920,
  caloriesPerDollar: 108.2,
  score: 81,
  band: 'sweet' as const,
  bandLabel: 'Sweet deal',
  confidence: 'med' as const,
  sampleCount: 6,
  tasteAvg: 5,
  qualityAvg: 5,
  portionAvg: 4,
  wouldOrderAgainPct: 100,
  ratingCount: 6,
  priceHistory: [{ weekStart: '2026-12-01', medianPrice: 8.5, sampleCount: 3 }],
  bitterHistory: [{ weekStart: '2026-12-01', score: 81, band: 'sweet' as const, sampleCount: 6 }],
  tags: [{ tag: 'filling', upVotes: 4, downVotes: 0 }],
  similarDishes: [
    {
      itemKey: 'chicken burrito (sample)',
      itemName: 'Chicken burrito (sample)',
      restaurantKey: 'quiet gem (sample)',
      restaurantName: 'Quiet Gem (sample)',
      cityKey: 'austin',
      city: 'Austin',
      typicalPrice: 7.25,
      typicalCalories: 880,
      caloriesPerDollar: 121,
      score: 78,
      band: 'solid' as const,
      sampleCount: 3,
    },
  ],
};

describe('Dish screen', () => {
  beforeEach(() => {
    mockRestaurant = 'crowd kitchen (sample)';
    mockPush.mockClear();
    (fetchDishDetail as jest.Mock).mockResolvedValue(detail);
  });

  it('shows dish stats and opens the restaurant and a similar dish', async () => {
    const screen = render(<DishScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('dish-page-name').props.children).toBe('Chicken burrito\u00A0(sample)');
    });
    expect(screen.getByTestId('dish-bitter-scale')).toBeTruthy();
    expect(screen.getByTestId('dish-bitter-scale').props.accessibilityLabel).toBe(
      'Score 81 out of 100, Sweet deal',
    );
    expect(screen.getByTestId('dish-bitter-history').props.accessibilityLabel).toBe(
      'Weekly score history',
    );
    expect(screen.getByTestId('dish-bitter-scale-band').props.children).toBe('Sweet deal');
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.getByTestId('screen-header-glass')).toBeTruthy();
    expect(screen.getByTestId('dish-score-glass')).toBeTruthy();
    expect(screen.getByTestId('dish-metrics-glass')).toBeTruthy();
    expect(screen.getByTestId('dish-typical-price')).toBeTruthy();
    expect(screen.getByTestId('dish-price-trend')).toBeTruthy();
    expect(screen.getByTestId('dish-tag-filling')).toBeTruthy();
    fireEvent.press(screen.getByTestId('dish-restaurant-link'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/restaurant',
      params: { name: 'Crowd Kitchen (sample)', city: 'Austin' },
    });
    fireEvent.press(screen.getByTestId('dish-similar-row'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(tabs)/dish',
      params: {
        city_key: 'austin',
        restaurant_key: 'quiet gem (sample)',
        item_key: 'chicken burrito (sample)',
        return_to: '',
        return_restaurant: '',
        return_city: '',
      },
    });
  });

  it('ignores an older response after opening another dish', async () => {
    let resolveFirst: (value: typeof detail) => void = () => {};
    (fetchDishDetail as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<typeof detail>((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const screen = render(<DishScreen />);
    (fetchDishDetail as jest.Mock).mockResolvedValueOnce({
      ...detail,
      restaurantKey: 'quiet gem (sample)',
      restaurantName: 'Quiet Gem (sample)',
    });
    mockRestaurant = 'quiet gem (sample)';
    screen.rerender(<DishScreen />);
    await waitFor(() => {
      expect(screen.getByText('Quiet Gem (sample)')).toBeTruthy();
    });
    await act(async () => {
      resolveFirst(detail);
    });
    expect(screen.getByText('Quiet Gem (sample)')).toBeTruthy();
    expect(screen.queryByText('Crowd Kitchen (sample)')).toBeNull();
  });

  it('shows the empty state when samples are short', async () => {
    (fetchDishDetail as jest.Mock).mockResolvedValue({ ...detail, sampleCount: 1 });
    const screen = render(<DishScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('dish-empty')).toBeTruthy();
    });
  });

  it('retries after an error', async () => {
    (fetchDishDetail as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const screen = render(<DishScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('dish-error')).toBeTruthy();
    });
    (fetchDishDetail as jest.Mock).mockResolvedValue(detail);
    fireEvent.press(screen.getByTestId('dish-retry'));
    await waitFor(() => {
      expect(screen.getByTestId('dish-bitter-scale')).toBeTruthy();
    });
  });
});
