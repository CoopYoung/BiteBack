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
      'Score 88 out of 100, Sweet deal',
    );
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.queryByTestId('discover-share-score-label')).toBeNull();
  });

  it('shows the band name on lower rows instead of Bitter Scale', () => {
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
          {
            restaurantKey: 'taco stand',
            cityKey: 'austin',
            restaurantName: 'Taco Stand',
            city: 'Austin',
            score: 73,
            band: 'solid',
            confidence: 'med',
            sampleCount: 6,
            reviewCount: 1,
            scoreDelta: null,
            sparkline: [],
          },
        ]}
      />,
    );
    expect(screen.getByTestId('discover-share-score-label').props.children).toBe('Solid');
    expect(screen.queryByText('Bitter Scale')).toBeNull();
  });
});
