import React from 'react';
import { render } from '@testing-library/react-native';
import { RatingChips } from '@/components/RatingChips';

describe('RatingChips', () => {
  it('shows taste, quality, portion, would-order-again, and the count', () => {
    const screen = render(
      <RatingChips
        summary={{
          count: 2,
          avgTaste: 4.5,
          avgQuality: 4,
          avgPortion: 3.5,
          wouldOrderAgainPct: 100,
          lastRatedAt: '2026-12-11T00:00:00.000Z',
        }}
      />,
    );
    expect(screen.getByText('Taste 4.5')).toBeTruthy();
    expect(screen.getByText('Quality 4.0')).toBeTruthy();
    expect(screen.getByText('Portion 3.5')).toBeTruthy();
    expect(screen.getByText('100% would order again')).toBeTruthy();
    expect(screen.getByText('2 ratings')).toBeTruthy();
  });

  it('shows an empty state when nobody has rated', () => {
    const screen = render(
      <RatingChips
        summary={{
          count: 0,
          avgTaste: null,
          avgQuality: null,
          avgPortion: null,
          wouldOrderAgainPct: null,
          lastRatedAt: null,
        }}
      />,
    );
    expect(screen.getByText('No meal ratings yet.')).toBeTruthy();
  });
});
