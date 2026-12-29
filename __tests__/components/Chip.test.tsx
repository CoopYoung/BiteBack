import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Chip } from '@/components/Chip';

describe('Chip', () => {
  it('calls onPress and exposes selected state', () => {
    const onPress = jest.fn();
    const screen = render(
      <Chip label="Austin" selected onPress={onPress} testID="city-chip" />,
    );
    expect(screen.getByTestId('city-chip').props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByTestId('city-chip'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
