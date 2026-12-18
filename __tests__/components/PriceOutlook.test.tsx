import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { PriceOutlook } from '@/components/PriceOutlook';
import type { PriceTrend } from '@/lib/prices';

const rising: PriceTrend = {
  scope: 'restaurant',
  itemName: null,
  sampleCount: 6,
  crowdAverage: 9,
  recentAverage: 10,
  previousAverage: 8,
  changeRatio: 0.25,
  direction: 'up',
  predictedPrice: 12,
  quotedPrice: null,
  versusTypicalRatio: null,
  verdict: 'unknown',
};

const taco: PriceTrend = {
  scope: 'item',
  itemName: 'Taco',
  sampleCount: 4,
  crowdAverage: 4,
  recentAverage: 4,
  previousAverage: 3,
  changeRatio: 1 / 3,
  direction: 'up',
  predictedPrice: 5,
  quotedPrice: 3,
  versusTypicalRatio: (3 - 5) / 5,
  verdict: 'below',
};

describe('PriceOutlook', () => {
  it('shows the restaurant trend and how the item compares', () => {
    const screen = render(
      <PriceOutlook
        restaurantTrend={rising}
        itemTrends={[taco]}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />
    );

    expect(screen.getByTestId('price-outlook-summary').props.children).toContain('Trending up');
    expect(screen.getByText('Taco')).toBeTruthy();
    expect(screen.getByText('40% under the expected price')).toBeTruthy();
  });

  it('retries a failed load', () => {
    const onRetry = jest.fn();
    const screen = render(
      <PriceOutlook
        restaurantTrend={null}
        itemTrends={[]}
        isLoading={false}
        error="Could not load price trends"
        onRetry={onRetry}
      />
    );

    fireEvent.press(screen.getByTestId('price-outlook-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
