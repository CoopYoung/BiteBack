import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockRequest = jest.fn();
const mockUpdate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: jest.fn(), back: jest.fn() }),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    requestPasswordReset: mockRequest,
    updatePassword: mockUpdate,
    needsPasswordReset: true,
  }),
}));

import ResetPasswordScreen from '@/app/(auth)/reset';
import NewPasswordScreen from '@/app/(auth)/new-password';

beforeEach(() => {
  mockRequest.mockReset();
  mockUpdate.mockReset();
  mockRequest.mockResolvedValue(undefined);
  mockUpdate.mockResolvedValue(undefined);
});

describe('password reset screens', () => {
  it('asks for a reset link and confirms without revealing the account', async () => {
    const screen = render(<ResetPasswordScreen />);
    fireEvent.changeText(screen.getByTestId('reset-email'), 'ada@biteback.test');
    fireEvent.press(screen.getByTestId('reset-submit'));

    await waitFor(() => {
      expect(mockRequest).toHaveBeenCalledWith('ada@biteback.test');
    });
    expect(screen.getByTestId('reset-sent').props.children).toContain('If that email has an account');
  });

  it('saves the new password when the recovery link is open', async () => {
    const screen = render(<NewPasswordScreen />);
    fireEvent.changeText(screen.getByTestId('new-password'), 'newpassword');
    fireEvent.changeText(screen.getByTestId('new-password-confirm'), 'newpassword');
    fireEvent.press(screen.getByTestId('new-password-submit'));

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith('newpassword');
    });
  });
});
