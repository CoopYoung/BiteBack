import React from 'react';
import { render } from '@testing-library/react-native';
import { DiscoverShareCard } from '@/components/DiscoverShareCard';

describe('DiscoverShareCard', () => {
  it('shows the city top restaurants', () => {
    const screen = render(
      <DiscoverShareCard
        city="Austin"
        rows={[
          {
            restaurantKey: 'crowd kitchen',
            cityKey: 'austin',
            restaurantName: 'Crowd Kitchen',
            city: 'Austin',
            score: 88,
            band: 'sweet',
            confidence: 'med',
            sampleCount: 8,
            reviewCount: 2,
            scoreDelta: null,
            sparkline: [],
          },
        ]}
      />,
    );
    expect(screen.getByText('Go now in Austin')).toBeTruthy();
    expect(screen.getByTestId('discover-share-restaurant').props.children).toBe('Crowd Kitchen');
    expect(screen.getByTestId('discover-share-dial')).toBeTruthy();
    expect(screen.getByTestId('discover-share-dial').props.accessibilityLabel).toBe(
      'Bitter Scale 88, Sweet deal',
    );
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.queryByTestId('discover-share-score-label')).toBeNull();
  });
});
