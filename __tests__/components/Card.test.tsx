import React from 'react';
import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { Card } from '@/components/Card';

describe('Card', () => {
  it('renders children', () => {
    const screen = render(
      <Card testID="card">
        <Text>Summary</Text>
      </Card>,
    );
    expect(screen.getByTestId('card')).toBeTruthy();
    expect(screen.getByText('Summary')).toBeTruthy();
  });
});
