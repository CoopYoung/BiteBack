import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { BitterScaleDial } from '@/components/BitterScaleDial';
import type { BitterScore } from '@/lib/bitterScale';

function scoreAt(value: number, bandLabel: string): BitterScore {
  return {
    restaurantKey: 'taco stand',
    cityKey: 'austin',
    restaurantName: 'Taco Stand',
    city: 'Austin',
    itemKey: null,
    score: value,
    rawScore: value,
    band: value >= 80 ? 'sweet' : value >= 60 ? 'solid' : value >= 40 ? 'meh' : 'bitter',
    bandLabel,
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
}

describe('BitterScaleDial', () => {
  it('shows the score and band, and keeps a descriptive accessibility label', () => {
    const screen = render(<BitterScaleDial score={scoreAt(82, 'Sweet deal')} />);
    expect(screen.getByTestId('bitter-scale-dial').props.accessibilityLabel).toBe(
      'Score 82 out of 100, Sweet deal',
    );
    expect(screen.getByTestId('bitter-scale-dial-score').props.accessibilityLabel).toBe('82');
    expect(screen.queryByText('Bitter Scale')).toBeNull();
    expect(screen.getByText('Sweet deal')).toBeTruthy();
    expect(screen.queryByText('Medium confidence')).toBeNull();
  });

  it.each([
    [5, 'Bitter - avoid'],
    [73, 'Solid'],
    [100, 'Sweet deal'],
  ] as const)('centers a %s score and its band over the ring', (value, bandLabel) => {
    const screen = render(<BitterScaleDial score={scoreAt(value, bandLabel)} testID="dial" />);
    const center = StyleSheet.flatten(screen.getByTestId('dial-center').props.style);
    const scoreStyle = StyleSheet.flatten(screen.getByTestId('dial-score').props.style);
    const bandStyle = StyleSheet.flatten(screen.getByTestId('dial-band').props.style);

    expect(center.position).toBe('absolute');
    expect(center.alignItems).toBe('center');
    expect(center.justifyContent).toBe('center');
    expect(center.top).toBe(0);
    expect(center.right).toBe(0);
    expect(center.bottom).toBe(0);
    expect(center.left).toBe(0);
    expect(scoreStyle.textAlign).toBe('center');
    expect(scoreStyle.letterSpacing).toBe(0);
    expect(scoreStyle.fontVariant).toEqual(['tabular-nums']);
    expect(bandStyle.textAlign).toBe('center');
    expect(screen.getByTestId('dial-score').props.accessibilityLabel).toBe(String(value));
    expect(screen.getByTestId('dial-band').props.children).toBe(bandLabel);
  });
});
