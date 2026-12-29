import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@react-navigation/native', () => {
  const ReactLib = require('react') as typeof import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactLib.useEffect(() => effect(), [effect]);
    },
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', display_name: 'Ada' },
  }),
}));

jest.mock('@/lib/api', () => ({
  fetchMyMonthlyInsights: jest.fn(),
  setMyMonthlyBudget: jest.fn(),
}));

jest.mock('lucide-react-native', () => ({
  ArrowLeft: () => null,
  Receipt: () => null,
}));

import InsightsScreen from '@/app/(tabs)/insights';
import { fetchMyMonthlyInsights, setMyMonthlyBudget } from '@/lib/api';

const insights = {
  month: '2026-12-01',
  timeZone: 'UTC',
  budget: 200,
  spent: 30,
  projectedSpend: 93,
  daysElapsed: 10,
  daysInMonth: 31,
  receiptCount: 2,
  avgCaloriesPerDollar: 80,
  avgBitterScale: 60,
  savedVsMedian: 1.5,
  topMeals: [{ id: 'r1', restaurantName: 'Burger', caloriesPerDollar: 180, total: 10 }],
};

describe('insights screen', () => {
  beforeEach(() => {
    (fetchMyMonthlyInsights as jest.Mock).mockResolvedValue(insights);
    (setMyMonthlyBudget as jest.Mock).mockResolvedValue(150);
  });

  it('shows spend, pace, savings, and the top meal', async () => {
    const screen = render(<InsightsScreen />);
    expect(await screen.findByText('$30.00')).toBeTruthy();
    expect(screen.getByText('Projected month-end spend $93.00')).toBeTruthy();
    expect(screen.getByText('Saved $1.50 vs city median')).toBeTruthy();
    expect(screen.getByText('Burger')).toBeTruthy();
  });

  it('saves a monthly budget', async () => {
    const screen = render(<InsightsScreen />);
    await screen.findByTestId('insights-budget-input');
    fireEvent.changeText(screen.getByTestId('insights-budget-input'), '150');
    fireEvent.press(screen.getByTestId('insights-budget-save'));
    await waitFor(() => {
      expect(setMyMonthlyBudget).toHaveBeenCalledWith('u1', 150);
    });
  });
});
