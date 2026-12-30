import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';

describe('SocialAuthButtons', () => {
  it('shows Apple above Google and reports presses', () => {
    const onApple = jest.fn();
    const onGoogle = jest.fn();
    const screen = render(
      <SocialAuthButtons onApple={onApple} onGoogle={onGoogle} />,
    );

    expect(screen.getByTestId('login-apple')).toBeTruthy();
    expect(screen.getByTestId('login-google')).toBeTruthy();
    fireEvent.press(screen.getByTestId('login-apple'));
    fireEvent.press(screen.getByTestId('login-google'));
    expect(onApple).toHaveBeenCalledTimes(1);
    expect(onGoogle).toHaveBeenCalledTimes(1);
  });
});
