import { Platform } from 'react-native';
import {
  fetchPaywallPackages,
  purchasesAvailability,
  purchasePaywallPackage,
} from '@/lib/purchases';

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: null },
}));

import { isDemoMode } from '@/lib/demo';

describe('purchases availability', () => {
  const original = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
    (isDemoMode as jest.Mock).mockReturnValue(false);
  });

  it('uses a fake paywall in demo mode', async () => {
    (isDemoMode as jest.Mock).mockReturnValue(true);
    expect(purchasesAvailability()).toBe('demo');
    const packages = await fetchPaywallPackages();
    expect(packages.map((entry) => entry.packageType)).toEqual(['MONTHLY', 'ANNUAL']);
    await expect(purchasePaywallPackage('$rc_monthly')).resolves.toMatchObject({
      status: 'purchased',
      isPremium: true,
    });
  });

  it('marks web as unsupported', () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    expect(purchasesAvailability()).toBe('unsupported');
  });
});
