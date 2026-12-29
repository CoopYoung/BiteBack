import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { ListRow } from '@/components/ListRow';

describe('ListRow', () => {
  it('opens from the full row and exposes a button label', () => {
    const onPress = jest.fn();
    const screen = render(
      <ListRow title="Taco Stand" subtitle="Austin" onPress={onPress} testID="spot-row" />,
    );
    fireEvent.press(screen.getByTestId('spot-row'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('spot-row').props.accessibilityRole).toBe('button');
    expect(screen.getByTestId('spot-row').props.accessibilityLabel).toBe('Taco Stand. Austin');
  });
});
