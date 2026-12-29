import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { COLORS } from '@/constants/colors';

jest.mock('@react-navigation/native', () => {
  const ReactNative = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactNative.useEffect(() => effect(), [effect]);
    },
  };
});

const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchReceiptHistory: jest.fn(),
  fetchCityBitterScores: jest.fn(),
  historyCursorFrom: jest.requireActual('@/lib/paging').historyCursorFrom,
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  GitCompare: () => null,
}));

import CompareScreen from '@/app/(tabs)/compare';
import { fetchCityBitterScores, fetchReceiptHistory } from '@/lib/api';

const grill = {
  id: 'grill',
  user_id: 'u1',
  restaurant_name: 'Gallery Grill',
  location_city: 'Austin',
  subtotal: 7,
  tax: 1,
  total: 8,
  total_calories: 1600,
  calories_per_dollar: 200,
  value_score: 200,
  created_at: '2026-12-17T18:00:00.000Z',
};

const salad = {
  id: 'salad',
  user_id: 'u1',
  restaurant_name: 'Salad Stop',
  location_city: 'Austin',
  subtotal: 9,
  tax: 1,
  total: 10,
  total_calories: 400,
  calories_per_dollar: 40,
  value_score: 40,
  created_at: '2026-12-16T18:00:00.000Z',
};

const draft = {
  id: 'draft',
  user_id: 'u1',
  restaurant_name: 'New Receipt',
  subtotal: 0,
  tax: 0,
  total: 0,
  total_calories: 0,
  calories_per_dollar: 0,
  value_score: 0,
  created_at: '2026-12-17T19:00:00.000Z',
};

beforeEach(() => {
  mockBack.mockClear();
  (fetchReceiptHistory as jest.Mock).mockReset();
  (fetchCityBitterScores as jest.Mock).mockResolvedValue([
    {
      restaurantKey: 'gallery grill',
      cityKey: 'austin',
      restaurantName: 'Gallery Grill',
      city: 'Austin',
      itemKey: null,
      score: 84,
      rawScore: 90,
      band: 'sweet',
      bandLabel: 'Sweet deal',
      confidence: 'low',
      sampleCount: 2,
      components: {
        value: 100,
        taste: 80,
        quality: 70,
        portion: 60,
        wouldOrderAgain: 100,
        consistency: 90,
      },
    },
  ]);
});

describe('CompareScreen', () => {
  it('shows the better deal after two scored meals are picked', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([grill, salad, draft]);
    const screen = render(<CompareScreen />);

    expect(await screen.findByText('Gallery Grill')).toBeTruthy();
    expect(screen.queryByText('New Receipt')).toBeNull();

    const meals = screen.getAllByTestId('compare-meal');
    fireEvent.press(meals[0]);
    fireEvent.press(meals[1]);

    expect(screen.getByTestId('compare-winner').props.children).toBe('Better deal');
    const scores = screen.getAllByTestId('compare-score');
    expect(scores[0].props.children).toEqual(['200', ' cal/$']);
    expect(StyleSheet.flatten(scores[0].props.style).color).toBe(COLORS.excellent);
    expect(scores[1].props.children).toEqual(['40', ' cal/$']);
    expect(StyleSheet.flatten(scores[1].props.style).color).toBe(COLORS.poor);
    expect(screen.getByTestId('compare-gap').props.children).toEqual(['160', ' more cal/$']);
    expect(screen.getAllByTestId('compare-bitter-scale').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sweet deal').length).toBeGreaterThan(0);
    expect(screen.getByTestId('compare-hint').props.children).toBe(
      'The higher calories per dollar is the better deal.',
    );
    expect(StyleSheet.flatten(screen.getByTestId('compare-end').props.style).color).not.toBe(COLORS.primary);
  });

  it('calls a matching score a tie', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([
      grill,
      { ...salad, calories_per_dollar: 200 },
    ]);
    const screen = render(<CompareScreen />);
    await screen.findByText('Salad Stop');
    const meals = screen.getAllByTestId('compare-meal');
    fireEvent.press(meals[0]);
    fireEvent.press(meals[1]);
    expect(screen.getByTestId('compare-tie').props.children).toBe('Same value');
    expect(screen.queryByTestId('compare-winner')).toBeNull();
  });

  it('asks for two meals when none are saved', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([]);
    const screen = render(<CompareScreen />);
    expect(await screen.findByTestId('compare-empty')).toBeTruthy();
  });

  it('shows an error and retries', async () => {
    (fetchReceiptHistory as jest.Mock)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([grill, salad]);
    const screen = render(<CompareScreen />);
    expect(await screen.findByText('Failed to load scans')).toBeTruthy();
    fireEvent.press(screen.getByTestId('compare-retry'));
    await waitFor(() => {
      expect(screen.getByText('Gallery Grill')).toBeTruthy();
    });
  });

  it('matches the Bitter Scale badge to the meal city, not another city', async () => {
    (fetchReceiptHistory as jest.Mock).mockResolvedValue([
      { ...grill, id: 'dallas-grill', location_city: 'Dallas' },
    ]);
    const screen = render(<CompareScreen />);
    expect(await screen.findByText('Gallery Grill')).toBeTruthy();
    expect(fetchCityBitterScores).toHaveBeenCalledWith();
    expect(screen.queryByTestId('compare-meal-bitter-scale')).toBeNull();
  });
});
