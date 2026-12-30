import { supabase } from '@/lib/supabase';
import {
  isDemoMode,
  demoFetchSubscription,
  demoPurchasePremium,
  demoRestorePremium,
  demoSyncPremium,
} from '@/lib/demo';
export {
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
export type { PaywallPackage, PurchaseOutcome, PurchasesAvailability } from '@/lib/purchases';
export { demoPurchasePremium, demoRestorePremium };

export interface SubscriptionRecord {
  entitlement: string;
  isActive: boolean;
  expiresAt: string | null;
  store: string | null;
  environment: string | null;
  lastEventType: string | null;
  lastEventAt: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asSubscription(value: unknown): SubscriptionRecord | null {
  const row = Array.isArray(value) ? asRecord(value[0]) : asRecord(value);
  if (!row || typeof row.entitlement !== 'string') return null;
  return {
    entitlement: row.entitlement,
    isActive: row.is_active === true || row.isActive === true,
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : typeof row.expiresAt === 'string' ? row.expiresAt : null,
    store: typeof row.store === 'string' ? row.store : null,
    environment: typeof row.environment === 'string' ? row.environment : null,
    lastEventType:
      typeof row.last_event_type === 'string'
        ? row.last_event_type
        : typeof row.lastEventType === 'string'
          ? row.lastEventType
          : null,
    lastEventAt:
      typeof row.last_event_at === 'string'
        ? row.last_event_at
        : typeof row.lastEventAt === 'string'
          ? row.lastEventAt
          : null,
  };
}

export async function fetchMySubscription(): Promise<SubscriptionRecord | null> {
  if (isDemoMode()) return demoFetchSubscription();
  try {
    const { data, error } = await supabase.rpc('get_my_subscription');
    if (error) throw error;
    return asSubscription(data);
  } catch (error) {
    throw new Error(
      `Failed to load subscription: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function syncPremium(): Promise<{ isPremium: boolean; expiresAt: string | null }> {
  if (isDemoMode()) return demoSyncPremium();
  try {
    const { data, error } = await supabase.functions.invoke('sync-premium', {
      body: {},
    });
    if (error) throw error;
    const row = asRecord(data);
    if (!row || row.ok !== true) {
      throw new Error(typeof row?.error === 'string' ? row.error : 'sync failed');
    }
    return {
      isPremium: row.is_premium === true,
      expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
    };
  } catch (error) {
    throw new Error(
      `Failed to sync premium: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
