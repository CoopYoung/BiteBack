import React from 'react';
import { render } from '@testing-library/react-native';
import { CountUp } from '@/components/CountUp';

describe('CountUp', () => {
  it('shows the formatted target immediately in tests', () => {
    const screen = render(
      <CountUp testID="spend" value={21} format={(value) => `$${value.toFixed(2)}`} />,
    );
    expect(screen.getByTestId('spend').props.accessibilityLabel).toBe('$21.00');
  });
});
