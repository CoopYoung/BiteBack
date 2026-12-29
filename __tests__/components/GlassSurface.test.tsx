import React from 'react';
import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { GlassSurface } from '@/components/GlassSurface';

describe('GlassSurface', () => {
  it('renders children on the glass surface', () => {
    const screen = render(
      <GlassSurface testID="glass">
        <Text>Frosted</Text>
      </GlassSurface>,
    );
    expect(screen.getByTestId('glass')).toBeTruthy();
    expect(screen.getByText('Frosted')).toBeTruthy();
  });
});
