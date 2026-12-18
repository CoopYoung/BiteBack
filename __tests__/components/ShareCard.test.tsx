import React from 'react';
import { render } from '@testing-library/react-native';
import { ShareCard } from '@/components/ShareCard';
import { COLORS } from '@/constants/colors';

describe('ShareCard', () => {
  it('shows the brand and the best meals', () => {
    const screen = render(
      <ShareCard
        displayName="Ada"
        meals={[
          { id: '1', restaurantName: 'Taco Stand', score: 200 },
          { id: '2', restaurantName: 'Salad Bar', score: 30 },
        ]}
      />
    );

    expect(screen.getByText('Bite Back')).toBeTruthy();
    expect(screen.getByText('More bread for your bread')).toBeTruthy();
    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('Taco Stand')).toBeTruthy();
    expect(screen.getByText('Excellent Deal')).toBeTruthy();
    expect(screen.getByText('Poor Value')).toBeTruthy();
    expect(screen.getByText('200').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ color: COLORS.excellent })])
    );
  });

  it('explains an empty card', () => {
    const screen = render(<ShareCard displayName="Ada" meals={[]} />);
    expect(screen.getByText('Save a scored receipt to share a card.')).toBeTruthy();
  });
});
