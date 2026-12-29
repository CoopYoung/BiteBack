import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { SegmentedControl } from '@/components/SegmentedControl';

describe('SegmentedControl', () => {
  it('keeps option testIDs and reports the next value', () => {
    const onChange = jest.fn();
    const screen = render(
      <SegmentedControl
        value="restaurants"
        onChange={onChange}
        options={[
          { id: 'restaurants', label: 'Restaurants', testID: 'discover-search-mode-restaurants' },
          { id: 'dishes', label: 'Dishes', testID: 'discover-search-mode-dishes' },
        ]}
      />,
    );
    expect(screen.getByTestId('discover-search-mode-restaurants').props.accessibilityState.selected).toBe(
      true,
    );
    fireEvent.press(screen.getByTestId('discover-search-mode-dishes'));
    expect(onChange).toHaveBeenCalledWith('dishes');
  });
});
