import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  clientHasPremiumEntitlement,
  configurePurchases,
  isDemoMode,
  syncPremium,
} from '@/lib/api';

/** Identify the signed-in diner with RevenueCat and sync a stale premium flag. */
export function PremiumSession() {
  const { user, refreshUser } = useAuth();
  const lastUserId = useRef<string | null>(null);

  useEffect(() => {
    if (isDemoMode() || !user?.id) {
      lastUserId.current = user?.id ?? null;
      return;
    }
    const userId = user.id;
    if (lastUserId.current === userId) return;
    lastUserId.current = userId;

    void (async () => {
      try {
        await configurePurchases(userId);
        const clientPremium = await clientHasPremiumEntitlement();
        if (clientPremium !== (user.is_premium === true)) {
          await syncPremium();
          await refreshUser();
        }
      } catch {
        // A failed sync leaves the server flag unchanged.
      }
    })();
  }, [refreshUser, user?.id, user?.is_premium]);

  return null;
}
