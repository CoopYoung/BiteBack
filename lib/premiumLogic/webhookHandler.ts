import { asUuid } from './ids.ts';
import {
  entitlementIdFromEnv,
  parseRevenueCatEvent,
  premiumFromEvent,
  type RevenueCatEvent,
} from './entitlement.ts';
import { readWebhookSecret } from './timingSafeEqual.ts';

export interface PremiumStore {
  recordEvent(input: {
    eventId: string;
    eventType: string;
    appUserId: string | null;
    environment: string | null;
  }): Promise<boolean>;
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

export interface WebhookResult {
  status: number;
  body: { ok: boolean; duplicate?: boolean; error?: string };
}

async function applyForUser(
  store: PremiumStore,
  event: RevenueCatEvent,
  userId: string,
  isPremium: boolean,
  entitlementId: string,
): Promise<void> {
  await store.applyEntitlement({
    userId,
    isPremium,
    entitlement: entitlementId,
    expiresAt: event.expirationAt,
    store: event.store,
    environment: event.environment,
    eventId: event.id,
    eventType: event.type,
    eventAt: event.eventAt,
  });
}

export async function handleRevenueCatWebhook(input: {
  authorization: string | null;
  secret: string | undefined;
  payload: unknown;
  store: PremiumStore;
  entitlementId?: string;
  nowMs?: number;
}): Promise<WebhookResult> {
  const secret = input.secret?.trim() ?? '';
  if (!secret) {
    return { status: 503, body: { ok: false, error: 'unavailable' } };
  }
  if (!readWebhookSecret(input.authorization, secret)) {
    return { status: 401, body: { ok: false, error: 'unauthorized' } };
  }

  const event = parseRevenueCatEvent(input.payload);
  if (!event) {
    return { status: 400, body: { ok: false, error: 'invalid' } };
  }

  const entitlementId = entitlementIdFromEnv(input.entitlementId);
  const recorded = await input.store.recordEvent({
    eventId: event.id,
    eventType: event.type,
    appUserId: asUuid(event.appUserId),
    environment: event.environment,
  });
  if (!recorded) {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  if (event.type === 'TRANSFER') {
    for (const fromId of event.transferredFrom) {
      const userId = asUuid(fromId);
      if (!userId) continue;
      await applyForUser(input.store, event, userId, false, entitlementId);
    }
    const destinations = event.transferredTo.length > 0
      ? event.transferredTo
      : event.appUserId
        ? [event.appUserId]
        : [];
    for (const toId of destinations) {
      const userId = asUuid(toId);
      if (!userId) continue;
      const grant = event.expirationAt == null || Date.parse(event.expirationAt) > (input.nowMs ?? Date.now());
      await applyForUser(input.store, event, userId, grant, entitlementId);
    }
    return { status: 200, body: { ok: true } };
  }

  const userId = asUuid(event.appUserId);
  if (!userId) {
    return { status: 200, body: { ok: true } };
  }

  const handled = [
    'INITIAL_PURCHASE',
    'RENEWAL',
    'PRODUCT_CHANGE',
    'UNCANCELLATION',
    'CANCELLATION',
    'EXPIRATION',
    'BILLING_ISSUE',
  ];
  if (!handled.includes(event.type)) {
    return { status: 200, body: { ok: true } };
  }

  const isPremium = premiumFromEvent(event, entitlementId, input.nowMs);
  await applyForUser(input.store, event, userId, isPremium, entitlementId);
  return { status: 200, body: { ok: true } };
}
