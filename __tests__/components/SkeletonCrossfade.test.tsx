import React from 'react';
import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';

describe('SkeletonCrossfade', () => {
  it('shows the skeleton while loading and the content after', () => {
    const screen = render(
      <SkeletonCrossfade loading skeleton={<Text>Loading rows</Text>}>
        <Text>Loaded rows</Text>
      </SkeletonCrossfade>,
    );
    expect(screen.getByText('Loading rows')).toBeTruthy();
    expect(screen.queryByText('Loaded rows')).toBeNull();

    screen.rerender(
      <SkeletonCrossfade loading={false} skeleton={<Text>Loading rows</Text>}>
        <Text>Loaded rows</Text>
      </SkeletonCrossfade>,
    );
    expect(screen.getByText('Loaded rows')).toBeTruthy();
    expect(screen.queryByText('Loading rows')).toBeNull();
  });
});
