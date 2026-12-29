import React from 'react';
import { render } from '@testing-library/react-native';
import { BitterScaleDial } from '@/components/BitterScaleDial';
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

describe('BitterScaleDial', () => {
  it('shows the score, Bitter Scale label, band, and confidence', () => {
    const screen = render(<BitterScaleDial score={score} />);
    expect(screen.getByTestId('bitter-scale-dial').props.accessibilityLabel).toBe(
      'Bitter Scale 82, Sweet deal, Medium confidence',
    );
    expect(screen.getByTestId('bitter-scale-dial-score').props.accessibilityLabel).toBe('82');
    expect(screen.getByText('Bitter Scale')).toBeTruthy();
    expect(screen.getByText('Sweet deal')).toBeTruthy();
    expect(screen.getByText('Medium confidence')).toBeTruthy();
  });
});
