import { entitlementIdFromEnv, parseSubscriberSnapshot, type SubscriberSnapshot } from './entitlement.ts';

export interface SyncPremiumStore {
  applyEntitlement(input: {
    userId: string;
    isPremium: boolean;
    entitlement: string;
    expiresAt: string | null;
    store: string | null;
    environment: string | null;
    eventId: string;
    eventType: string;
    eventAt: string | null;
  }): Promise<boolean>;
}

export interface SyncPremiumResult {
  status: number;
  body: {
    ok: boolean;
    is_premium?: boolean;
    expires_at?: string | null;
    error?: string;
  };
}

export async function fetchRevenueCatSubscriber(input: {
  appUserId: string;
  secretApiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const base = (input.baseUrl ?? 'https://api.revenuecat.com').replace(/\/$/, '');
  const response = await fetchImpl(`${base}/v1/subscribers/${encodeURIComponent(input.appUserId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${input.secretApiKey}`,
      Accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new Error(`revenuecat ${response.status}`);
  }
  return response.json() as Promise<unknown>;
}

export async function syncPremiumFromRevenueCat(input: {
  userId: string;
  secretApiKey: string | undefined;
  store: SyncPremiumStore;
  entitlementId?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
  clientPremiumFlag?: unknown;
}): Promise<SyncPremiumResult> {
  // Client-sent premium flags are ignored. The REST subscriber is the source.
  void input.clientPremiumFlag;
  const secret = input.secretApiKey?.trim() ?? '';
  if (!secret) {
    return { status: 503, body: { ok: false, error: 'unavailable' } };
  }

  const entitlementId = entitlementIdFromEnv(input.entitlementId);
  let payload: unknown;
  try {
    payload = await fetchRevenueCatSubscriber({
      appUserId: input.userId,
      secretApiKey: secret,
      baseUrl: input.baseUrl,
      fetchImpl: input.fetchImpl,
    });
  } catch {
    return { status: 502, body: { ok: false, error: 'provider' } };
  }

  const snapshot: SubscriberSnapshot = parseSubscriberSnapshot(
    payload,
    input.userId,
    entitlementId,
    input.nowMs,
  );
  const isPremium = await input.store.applyEntitlement({
    userId: input.userId,
    isPremium: snapshot.isPremium,
    entitlement: entitlementId,
    expiresAt: snapshot.expiresAt,
    store: snapshot.store,
    environment: snapshot.environment,
    eventId: `sync:${input.userId}:${Date.now()}`,
    eventType: 'SYNC',
    eventAt: new Date(input.nowMs ?? Date.now()).toISOString(),
  });

  return {
    status: 200,
    body: {
      ok: true,
      is_premium: isPremium,
      expires_at: snapshot.expiresAt,
    },
  };
}
