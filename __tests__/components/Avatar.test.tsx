import React from 'react';
import { render } from '@testing-library/react-native';
import { Avatar } from '@/components/Avatar';

describe('Avatar', () => {
  it('shows initials from the display name', () => {
    const screen = render(<Avatar name="Ada Lovelace" testID="avatar" />);
    expect(screen.getByText('AL')).toBeTruthy();
    expect(screen.getByTestId('avatar').props.accessibilityLabel).toBe('Ada Lovelace avatar');
  });
});
