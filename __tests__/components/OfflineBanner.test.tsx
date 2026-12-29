import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { OfflineBanner } from '@/components/OfflineBanner';
import {
  recordNetworkFailure,
  recordNetworkSuccess,
  resetConnectivityForTests,
} from '@/lib/connectivity';

describe('OfflineBanner', () => {
  beforeEach(() => {
    resetConnectivityForTests();
  });

  it('hides while the app is online', () => {
    render(<OfflineBanner />);
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });

  it('shows an accessible banner after consecutive network failures', () => {
    recordNetworkFailure(new TypeError('Failed to fetch'));
    recordNetworkFailure(new TypeError('Failed to fetch'));
    render(<OfflineBanner />);
    const banner = screen.getByTestId('offline-banner');
    expect(banner.props.accessibilityRole).toBe('alert');
    expect(String(banner.props.children)).toContain('You are offline');
  });

  it('hides again after a successful request', () => {
    recordNetworkFailure(new TypeError('Failed to fetch'));
    recordNetworkFailure(new TypeError('Failed to fetch'));
    recordNetworkSuccess();
    render(<OfflineBanner />);
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });
});
