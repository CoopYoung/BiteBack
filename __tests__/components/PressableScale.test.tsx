import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { PressableScale } from '@/components/PressableScale';

describe('PressableScale', () => {
  it('calls onPress and keeps the accessibility label', () => {
    const onPress = jest.fn();
    const screen = render(
      <PressableScale testID="press" accessibilityLabel="Scan receipt" onPress={onPress}>
        <Text>Scan receipt</Text>
      </PressableScale>,
    );
    fireEvent.press(screen.getByTestId('press'));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Scan receipt')).toBeTruthy();
  });
});
