import React from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';
import { RollingDigits, rollingDigitSlotHeight } from '@/components/RollingDigits';

describe('RollingDigits', () => {
  it.each(['5', '73', '100'])('centers %s with tabular figures and no trailing tracking', (text) => {
    const screen = render(
      <RollingDigits
        testID="digits"
        text={text}
        style={{ fontSize: 40, letterSpacing: -1.2, fontVariant: ['tabular-nums'] }}
      />,
    );
    const node = screen.getByTestId('digits');
    const style = StyleSheet.flatten(node.props.style);
    expect(node.props.accessibilityLabel).toBe(text);
    expect(style.textAlign).toBe('center');
    expect(style.letterSpacing).toBe(0);
    expect(style.fontVariant).toEqual(['tabular-nums']);
  });

  it('sizes the drum slot from the type size', () => {
    expect(rollingDigitSlotHeight({ fontSize: 40 })).toBe(48);
    expect(rollingDigitSlotHeight({ fontSize: 28 })).toBe(34);
  });
});
