import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';

describe('SkeletonCrossfade', () => {
  it('keeps full-height content within its container', () => {
    const screen = render(
      <SkeletonCrossfade loading={false} skeleton={<Text>Loading rows</Text>} style={{ flex: 1 }}>
        <Text testID="loaded-row">Loaded rows</Text>
      </SkeletonCrossfade>,
    );
    let content = screen.getByTestId('loaded-row').parent;
    while (content && StyleSheet.flatten(content.props.style)?.flex !== 1) {
      content = content.parent;
    }
    expect(content).not.toBe(screen.getByTestId('skeleton-crossfade'));
    const style = StyleSheet.flatten(content?.props.style);
    expect(style?.flex).toBe(1);
    expect(style?.minHeight).toBe(0);
  });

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
