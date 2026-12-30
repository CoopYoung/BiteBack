import { demoSyncPremium, isDemoMode } from '@/lib/demo';
import { DEFAULT_PREMIUM_ENTITLEMENT } from '@/lib/premiumLogic/entitlement';

export type PurchasesAvailability = 'demo' | 'store' | 'expo-go' | 'unsupported';

export interface PaywallPackage {
  identifier: string;
  packageType: string;
  title: string;
  priceString: string;
  periodLabel: string;
}

export interface PurchaseOutcome {
  status: 'purchased' | 'cancelled' | 'pending' | 'error' | 'unsupported';
  message?: string;
  isPremium?: boolean;
}

type PurchasesModule = typeof import('react-native-purchases').default;

let configuredFor: string | null = null;

function platformOS(): string {
  try {
    const { Platform } = require('react-native') as typeof import('react-native');
    return Platform.OS;
  } catch {
    return 'web';
  }
}

function isExpoGo(): boolean {
  try {
    const Constants = require('expo-constants').default as { appOwnership?: string | null };
    return Constants.appOwnership === 'expo';
  } catch {
    return false;
  }
}

function loadPurchases(): PurchasesModule | null {
  // Web has no store SDK. Skip the native module so Expo web never crashes.
  if (platformOS() === 'web') return null;
  try {
    const loaded = require('react-native-purchases') as { default?: PurchasesModule } & PurchasesModule;
    const purchases = loaded.default ?? loaded;
    if (!purchases || typeof purchases.configure !== 'function') return null;
    return purchases;
  } catch {
    return null;
  }
}

export function premiumEntitlementId(): string {
  const env = process.env as Record<string, string | undefined>;
  const value = env.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID?.trim();
  return value || DEFAULT_PREMIUM_ENTITLEMENT;
}

export function purchasesAvailability(): PurchasesAvailability {
  if (isDemoMode()) return 'demo';
  const os = platformOS();
  if (os === 'web') return 'unsupported';
  if (isExpoGo()) return 'expo-go';
  if (os === 'ios' || os === 'android') return 'store';
  return 'unsupported';
}

function readPublicEnv(name: string): string {
  const env = process.env as Record<string, string | undefined>;
  return env[name]?.trim() ?? '';
}

function platformApiKey(): string {
  const os = platformOS();
  if (os === 'ios') return readPublicEnv('EXPO_PUBLIC_REVENUECAT_IOS_KEY');
  if (os === 'android') return readPublicEnv('EXPO_PUBLIC_REVENUECAT_ANDROID_KEY');
  return '';
}

export async function configurePurchases(appUserId: string): Promise<boolean> {
  const availability = purchasesAvailability();
  if (availability === 'demo' || availability === 'unsupported') return false;
  const apiKey = platformApiKey();
  if (!apiKey || !appUserId) return false;
  const Purchases = loadPurchases();
  if (!Purchases) return false;
  try {
    if (configuredFor == null) {
      Purchases.configure({ apiKey, appUserID: appUserId });
      configuredFor = appUserId;
    } else if (configuredFor !== appUserId) {
      await Purchases.logIn(appUserId);
      configuredFor = appUserId;
    }
    return true;
  } catch {
    return false;
  }
}

export async function logOutPurchases(): Promise<void> {
  configuredFor = null;
  if (purchasesAvailability() === 'demo' || purchasesAvailability() === 'unsupported') return;
  const Purchases = loadPurchases();
  if (!Purchases) return;
  try {
    await Purchases.logOut();
  } catch {
    // Signing out of the store SDK must not block app sign-out.
  }
}

function periodLabel(packageType: string): string {
  if (packageType === 'ANNUAL') return 'Annual';
  if (packageType === 'MONTHLY') return 'Monthly';
  return packageType;
}

export async function fetchPaywallPackages(): Promise<PaywallPackage[]> {
  if (purchasesAvailability() === 'demo') {
    return [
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
    ];
  }
  const Purchases = loadPurchases();
  if (!Purchases) return [];
  try {
    const offerings = await Purchases.getOfferings();
    const current = offerings.current;
    const packages = current?.availablePackages ?? [];
    return packages
      .filter((entry) => entry.packageType === 'MONTHLY' || entry.packageType === 'ANNUAL')
      .map((entry) => ({
        identifier: entry.identifier,
        packageType: entry.packageType,
        title: periodLabel(entry.packageType),
        priceString: entry.product.priceString,
        periodLabel: periodLabel(entry.packageType),
      }));
  } catch {
    return [];
  }
}

export async function clientHasPremiumEntitlement(): Promise<boolean> {
  if (purchasesAvailability() === 'demo' || purchasesAvailability() === 'unsupported') {
    return false;
  }
  const Purchases = loadPurchases();
  if (!Purchases) return false;
  try {
    const info = await Purchases.getCustomerInfo();
    return typeof info.entitlements.active[premiumEntitlementId()] !== 'undefined';
  } catch {
    return false;
  }
}

export async function purchasePaywallPackage(identifier: string): Promise<PurchaseOutcome> {
  if (purchasesAvailability() === 'demo') {
    return { status: 'purchased', isPremium: true };
  }
  if (purchasesAvailability() === 'unsupported') {
    return {
      status: 'unsupported',
      message: 'Purchases are available in the iOS and Android app',
    };
  }
  const Purchases = loadPurchases();
  if (!Purchases) {
    return { status: 'error', message: 'Purchases are unavailable right now.' };
  }
  try {
    const offerings = await Purchases.getOfferings();
    const selected = offerings.current?.availablePackages.find((entry) => entry.identifier === identifier);
    if (!selected) {
      return { status: 'error', message: 'That plan is not available right now.' };
    }
    const result = await Purchases.purchasePackage(selected);
    const active = typeof result.customerInfo.entitlements.active[premiumEntitlementId()] !== 'undefined';
    return { status: 'purchased', isPremium: active };
  } catch (error) {
    const record = error && typeof error === 'object' ? (error as { userCancelled?: boolean; code?: string; message?: string }) : null;
    if (record?.userCancelled || record?.code === '1') {
      return { status: 'cancelled', message: 'Purchase cancelled.' };
    }
    if (record?.code === '20' || (record?.message ?? '').toLowerCase().includes('pending')) {
      return { status: 'pending', message: 'Purchase pending. Premium unlocks when the store confirms it.' };
    }
    return { status: 'error', message: 'Could not complete the purchase.' };
  }
}

export async function restorePaywallPurchases(): Promise<PurchaseOutcome> {
  if (purchasesAvailability() === 'demo') {
    // Restore reports an earlier demo purchase. It does not grant premium.
    return { status: 'purchased', isPremium: demoSyncPremium().isPremium };
  }
  if (purchasesAvailability() === 'unsupported') {
    return {
      status: 'unsupported',
      message: 'Purchases are available in the iOS and Android app',
    };
  }
  const Purchases = loadPurchases();
  if (!Purchases) {
    return { status: 'error', message: 'Could not restore purchases.' };
  }
  try {
    const info = await Purchases.restorePurchases();
    const active = typeof info.entitlements.active[premiumEntitlementId()] !== 'undefined';
    return { status: 'purchased', isPremium: active };
  } catch {
    return { status: 'error', message: 'Could not restore purchases.' };
  }
}

export async function subscriptionManagementUrl(): Promise<string | null> {
  if (purchasesAvailability() === 'demo' || purchasesAvailability() === 'unsupported') return null;
  const Purchases = loadPurchases();
  if (!Purchases) return null;
  try {
    const info = await Purchases.getCustomerInfo();
    return info.managementURL;
  } catch {
    return null;
  }
}

export async function openManageSubscriptions(): Promise<boolean> {
  if (purchasesAvailability() === 'demo' || purchasesAvailability() === 'unsupported') return false;
  const Purchases = loadPurchases();
  if (!Purchases) return false;
  try {
    await Purchases.showManageSubscriptions();
    return true;
  } catch {
    return false;
  }
}
