import React from 'react';
import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { RowMotion } from '@/components/RowMotion';

describe('RowMotion', () => {
  it('calls onExited when a row leaves', () => {
    const onExited = jest.fn();
    const screen = render(
      <RowMotion exiting onExited={onExited}>
        <Text>Draft scan</Text>
      </RowMotion>,
    );
    expect(screen.getByText('Draft scan', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Draft scan')).toBeNull();
    expect(onExited).toHaveBeenCalledTimes(1);
  });
});
