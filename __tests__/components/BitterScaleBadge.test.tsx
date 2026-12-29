import React from 'react';
import { render } from '@testing-library/react-native';
import { BitterScaleBadge, BitterScaleBreakdown } from '@/components/BitterScaleBadge';
import type { BitterScore } from '@/lib/bitterScale';

const score: BitterScore = {
  restaurantKey: 'taco stand',
  cityKey: 'austin',
  restaurantName: 'Taco Stand',
  city: 'Austin',
  itemKey: null,
  score: 82,
  rawScore: 88,
  band: 'sweet',
  bandLabel: 'Sweet deal',
  confidence: 'med',
  sampleCount: 8,
  components: {
    value: 90,
    taste: 75,
    quality: 70,
    portion: 60,
    wouldOrderAgain: 80,
    consistency: null,
  },
};

describe('BitterScaleBadge', () => {
  it('shows the band-colored score and band name with an accessible label', () => {
    const screen = render(<BitterScaleBadge score={score} />);
    expect(screen.getByTestId('bitter-scale-badge').props.accessibilityLabel).toBe(
      'Score 82 out of 100, Sweet deal, Medium confidence',
    );
    expect(screen.getByText('82')).toBeTruthy();
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.getByText('Sweet deal')).toBeTruthy();
    expect(screen.queryByText('Medium confidence')).toBeNull();
  });

  it('renders nothing when there is no score', () => {
    const screen = render(<BitterScaleBadge score={null} />);
    expect(screen.queryByTestId('bitter-scale-badge')).toBeNull();
  });

  it('shows the hero score and band as the primary verdict', () => {
    const screen = render(<BitterScaleBadge score={score} hero testID="hero-bitter" />);
    expect(screen.getByTestId('hero-bitter-score').props.accessibilityLabel).toBe('82');
    expect(screen.getByTestId('hero-bitter-band').props.children).toBe('Sweet deal');
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.getByTestId('hero-bitter').props.accessibilityLabel).toBe(
      'Score 82 out of 100, Sweet deal',
    );
  });

  it('lists each component on the breakdown', () => {
    const screen = render(<BitterScaleBreakdown score={score} />);
    expect(screen.getByText('Value')).toBeTruthy();
    expect(screen.getByTestId('bitter-scale-breakdown-value').props.children).toBe('90');
    expect(screen.getByTestId('bitter-scale-breakdown-consistency').props.children).toBe('No data');
  });
});
