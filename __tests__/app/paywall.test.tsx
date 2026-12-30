import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack, push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const ReactLib = require('react') as typeof import('react');
    ReactLib.useEffect(() => effect(), [effect]);
  },
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', is_premium: false },
    refreshUser: jest.fn().mockResolvedValue(undefined),
  }),
}));

jest.mock('@/lib/api', () => ({
  isDemoMode: () => true,
  fetchMySubscription: jest.fn().mockResolvedValue(null),
  syncPremium: jest.fn(),
  demoPurchasePremium: jest.fn(() => ({ id: 'user-1', is_premium: true })),
  demoRestorePremium: jest.fn(() => ({ id: 'user-1', is_premium: false })),
  configurePurchases: jest.fn().mockResolvedValue(false),
  fetchPaywallPackages: jest.fn().mockResolvedValue([
    {
      identifier: '$rc_monthly',
      packageType: 'MONTHLY',
      title: 'Monthly',
      priceString: '$4.99',
      periodLabel: 'Monthly',
    },
    {
      identifier: '$rc_annual',
      packageType: 'ANNUAL',
      title: 'Annual',
      priceString: '$39.99',
      periodLabel: 'Annual',
    },
  ]),
  purchasePaywallPackage: jest.fn().mockResolvedValue({ status: 'purchased', isPremium: true }),
  restorePaywallPurchases: jest.fn().mockResolvedValue({ status: 'purchased', isPremium: true }),
  purchasesAvailability: jest.fn(() => 'demo'),
  subscriptionManagementUrl: jest.fn().mockResolvedValue(null),
  openManageSubscriptions: jest.fn().mockResolvedValue(false),
}));

import PaywallScreen from '@/app/(tabs)/paywall';
import { demoPurchasePremium, demoRestorePremium, purchasePaywallPackage } from '@/lib/api';

describe('paywall screen', () => {
  it('shows demo packages, benefits, restore, and legal links', async () => {
    const screen = render(<PaywallScreen />);
    expect(await screen.findByTestId('paywall-package-monthly')).toBeTruthy();
    expect(screen.getByTestId('paywall-package-annual')).toBeTruthy();
    expect(screen.getByText('100 receipt scans a day')).toBeTruthy();
    expect(screen.getByText('10 crowd picks')).toBeTruthy();
    expect(screen.getByTestId('paywall-restore')).toBeTruthy();
    expect(screen.getByTestId('paywall-manage')).toBeTruthy();
    expect(screen.getByTestId('paywall-terms')).toBeTruthy();
    expect(screen.getByTestId('paywall-privacy')).toBeTruthy();
    expect(screen.getByTestId('paywall-autorenew')).toBeTruthy();
    expect(screen.getByTestId('paywall-demo')).toBeTruthy();
    expect(screen.queryByText('Bitter Scale')).toBeNull();

    fireEvent.press(screen.getByTestId('paywall-subscribe'));
    await waitFor(() => {
      expect(purchasePaywallPackage).toHaveBeenCalled();
      expect(demoPurchasePremium).toHaveBeenCalled();
    });
  });

  it('does not claim premium when a demo restore finds no earlier purchase', async () => {
    const screen = render(<PaywallScreen />);
    expect(await screen.findByTestId('paywall-package-monthly')).toBeTruthy();
    const callsBefore = (demoPurchasePremium as jest.Mock).mock.calls.length;
    fireEvent.press(screen.getByTestId('paywall-restore'));
    await waitFor(() => {
      expect(demoRestorePremium).toHaveBeenCalled();
      expect(screen.getByText('No active Premium purchase was found to restore.')).toBeTruthy();
    });
    expect((demoPurchasePremium as jest.Mock).mock.calls.length).toBe(callsBefore);
    expect(screen.queryByTestId('paywall-success')).toBeNull();
  });

  it('reports premium after a demo purchase', async () => {
    const screen = render(<PaywallScreen />);
    expect(await screen.findByTestId('paywall-package-monthly')).toBeTruthy();
    fireEvent.press(screen.getByTestId('paywall-subscribe'));
    expect(await screen.findByTestId('paywall-success')).toBeTruthy();
  });
});
