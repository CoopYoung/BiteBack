import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

const mockSignIn = jest.fn();
const mockSignUp = jest.fn();

jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => false }),
}));
jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ signIn: mockSignIn, signUp: mockSignUp }),
}));

import LoginScreen from '@/app/(auth)/index';
import SignupScreen from '@/app/(auth)/signup';

describe('authentication error messages', () => {
  it.each([
    [{ message: 'This text is not allowed. Remove offensive language and try again.', code: 'P0001' },
      'This text is not allowed. Remove offensive language and try again.'],
    [new Error('Email already registered'), 'Email already registered'],
    [null, 'Failed to sign up'],
  ])('shows the signup failure %#', async (failure, expected) => {
    mockSignUp.mockRejectedValueOnce(failure);
    const screen = render(<SignupScreen />);
    fireEvent.changeText(screen.getByTestId('signup-username'), 'diner');
    fireEvent.changeText(screen.getByTestId('signup-email'), 'diner@sample.test');
    fireEvent.changeText(screen.getByTestId('signup-password'), 'password123');
    fireEvent.changeText(screen.getByTestId('signup-confirm'), 'password123');
    fireEvent.press(screen.getByTestId('signup-submit'));
    expect(await screen.findByText(expected)).toBeTruthy();
  });

  it.each([
    [{ message: 'Profile unavailable' }, 'Profile unavailable'],
    [new Error('Invalid credentials'), 'Invalid credentials'],
    [undefined, 'Failed to sign in'],
  ])('shows the login failure %#', async (failure, expected) => {
    mockSignIn.mockRejectedValueOnce(failure);
    const screen = render(<LoginScreen />);
    fireEvent.changeText(screen.getByTestId('login-email'), 'diner@sample.test');
    fireEvent.changeText(screen.getByTestId('login-password'), 'password123');
    fireEvent.press(screen.getByTestId('login-submit'));
    expect(await screen.findByText(expected)).toBeTruthy();
  });
});
