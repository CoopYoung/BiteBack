import React from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { fireEvent, render, waitFor, within } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useSegments: () => ['(tabs)'],
}));

import { ToastHost } from '@/components/ToastHost';
import { resetToasts, showToast } from '@/lib/toast';

describe('ToastHost', () => {
  beforeEach(() => {
    resetToasts();
    jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  });

  it('shows a stacked glass toast and announces it', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    const screen = render(<ToastHost />);
    showToast('success', 'Saved restaurant');
    expect(await screen.findByTestId('toast-success')).toBeTruthy();
    expect(screen.getByText('Saved restaurant')).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Saved restaurant');
    const message = screen.getByLabelText('Saved restaurant');
    expect(within(message).queryByLabelText('Dismiss notification')).toBeNull();
    expect(screen.getByLabelText('Dismiss notification')).toBeTruthy();
    platform.restore();
  });

  it('announces Android toasts through a live region', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    (AccessibilityInfo.announceForAccessibility as jest.Mock).mockClear();
    const screen = render(<ToastHost />);
    showToast('error', 'Could not save');
    const message = await screen.findByLabelText('Could not save');
    expect(message.props.accessibilityLiveRegion).toBe('assertive');
    expect(AccessibilityInfo.announceForAccessibility).not.toHaveBeenCalled();
    platform.restore();
  });

  it('dismisses a toast from the close button', async () => {
    const screen = render(<ToastHost />);
    const id = showToast('error', 'Could not update this favorite');
    expect(await screen.findByTestId('toast-error')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`toast-dismiss-${id}`));
    await waitFor(() => {
      expect(screen.queryByTestId('toast-error')).toBeNull();
    });
  });
});
