import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('@/lib/api', () => ({
  fetchOwnRestaurantVerdict: jest.fn(),
  fetchRestaurantVerdictTally: jest.fn(),
  saveRestaurantVerdict: jest.fn(),
}));

import { VerdictCard } from '@/components/VerdictCard';
import {
  fetchOwnRestaurantVerdict,
  fetchRestaurantVerdictTally,
  saveRestaurantVerdict,
} from '@/lib/api';

describe('VerdictCard', () => {
  beforeEach(() => {
    (fetchRestaurantVerdictTally as jest.Mock).mockResolvedValue({
      goCount: 1,
      avoidCount: 1,
      totalCount: 2,
      goPct: 50,
    });
    (fetchOwnRestaurantVerdict as jest.Mock).mockResolvedValue(null);
    (saveRestaurantVerdict as jest.Mock).mockResolvedValue({
      id: 'v1',
      user_id: 'u1',
      verdict: 'go',
      caption: 'Tasty',
      restaurant_key: 'taco stand',
      city_key: 'austin',
      restaurant_name: 'Taco Stand',
      city: 'Austin',
      created_at: '2026-12-20T00:00:00.000Z',
    });
  });

  it('shows the tally and saves a Go verdict', async () => {
    const screen = render(
      <VerdictCard userId="u1" restaurantName="Taco Stand" city="Austin" receiptId="r1" />,
    );
    expect(await screen.findByText('1 Go · 1 Avoid · 50% Go')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('verdict-note'), 'Tasty');
    fireEvent.press(screen.getByTestId('verdict-go'));
    await waitFor(() => {
      expect(saveRestaurantVerdict).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u1', verdict: 'go', note: 'Tasty', receiptId: 'r1' }),
      );
    });
  });

  it('retries after a tally load error', async () => {
    (fetchRestaurantVerdictTally as jest.Mock)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ goCount: 0, avoidCount: 0, totalCount: 0, goPct: null });
    const screen = render(<VerdictCard userId="u1" restaurantName="Taco Stand" city="Austin" />);
    expect(await screen.findByText('Could not load Go / Avoid')).toBeTruthy();
    fireEvent.press(screen.getByTestId('verdict-retry'));
    expect(await screen.findByText('No Go or Avoid verdicts yet. Be the first to mark this restaurant.')).toBeTruthy();
  });
});
