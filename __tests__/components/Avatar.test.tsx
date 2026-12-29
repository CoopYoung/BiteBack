import React from 'react';
import { render } from '@testing-library/react-native';
import { Avatar, initialsFrom } from '@/components/Avatar';

describe('Avatar', () => {
  it('shows initials from the display name', () => {
    const screen = render(<Avatar name="Ada Lovelace" testID="avatar" />);
    expect(screen.getByText('AL')).toBeTruthy();
    expect(screen.getByTestId('avatar').props.accessibilityLabel).toBe('Ada Lovelace avatar');
  });

  it('uses letters only and ignores punctuation in sample names', () => {
    expect(initialsFrom('ada (sample)')).toBe('AS');
    const screen = render(<Avatar name="ada (sample)" handle="ada" testID="avatar" />);
    expect(screen.getByText('AS')).toBeTruthy();
    expect(screen.queryByText('A(')).toBeNull();
  });

  it('falls back to the first letter of the handle', () => {
    expect(initialsFrom('(...)', 'ada')).toBe('A');
    const screen = render(<Avatar name="()" handle="sam" />);
    expect(screen.getByText('S')).toBeTruthy();
  });
});
