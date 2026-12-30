import { Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import {
  clientHasPremiumEntitlement,
  configurePurchases,
  fetchPaywallPackages,
  logOutPurchases,
  openManageSubscriptions,
  purchasePaywallPackage,
  purchasesAvailability,
  restorePaywallPurchases,
  subscriptionManagementUrl,
} from '@/lib/purchases';

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: null },
}));

describe('native purchases client', () => {
  const original = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = 'appl_test';
    (Purchases.getOfferings as jest.Mock).mockResolvedValue({
      current: {
        availablePackages: [
          {
            identifier: '$rc_monthly',
            packageType: 'MONTHLY',
            product: { priceString: '$4.99' },
          },
          {
            identifier: '$rc_annual',
            packageType: 'ANNUAL',
            product: { priceString: '$39.99' },
          },
        ],
      },
    });
    (Purchases.getCustomerInfo as jest.Mock).mockResolvedValue({
      entitlements: { active: { premium: { identifier: 'premium' } } },
      managementURL: 'https://apps.apple.com/account/subscriptions',
    });
    (Purchases.purchasePackage as jest.Mock).mockResolvedValue({
      customerInfo: { entitlements: { active: { premium: {} } } },
    });
    (Purchases.restorePurchases as jest.Mock).mockResolvedValue({
      entitlements: { active: { premium: {} } },
      managementURL: 'https://apps.apple.com/account/subscriptions',
    });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
  });

  it('configures, loads packages, purchases, restores, and reads management URL', async () => {
    expect(purchasesAvailability()).toBe('store');
    await expect(configurePurchases('user-1')).resolves.toBe(true);
    await expect(configurePurchases('user-2')).resolves.toBe(true);
    const packages = await fetchPaywallPackages();
    expect(packages).toHaveLength(2);
    await expect(clientHasPremiumEntitlement()).resolves.toBe(true);
    await expect(purchasePaywallPackage('$rc_monthly')).resolves.toMatchObject({ status: 'purchased' });
    await expect(restorePaywallPurchases()).resolves.toMatchObject({ status: 'purchased', isPremium: true });
    await expect(subscriptionManagementUrl()).resolves.toContain('apple.com');
    await expect(openManageSubscriptions()).resolves.toBe(true);
    await logOutPurchases();
    expect(Purchases.logOut).toHaveBeenCalled();
  });

  it('maps cancelled and missing package purchases', async () => {
    await configurePurchases('user-1');
    (Purchases.purchasePackage as jest.Mock).mockRejectedValue({ userCancelled: true });
    await expect(purchasePaywallPackage('$rc_monthly')).resolves.toMatchObject({ status: 'cancelled' });
    await expect(purchasePaywallPackage('missing')).resolves.toMatchObject({ status: 'error' });
  });
});
