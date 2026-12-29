import React from 'react';
import { render } from '@testing-library/react-native';
import { StatTile } from '@/components/StatTile';

describe('StatTile', () => {
  it('shows the value and label', () => {
    const screen = render(<StatTile value="$12.40" label="Spent" testID="spend" valueTestID="spend-value" />);
    expect(screen.getByTestId('spend-value').props.children).toBe('$12.40');
    expect(screen.getByText('Spent')).toBeTruthy();
  });
});
