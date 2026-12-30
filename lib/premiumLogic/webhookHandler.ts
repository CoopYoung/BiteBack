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
    expiresFromUserId?: string | null;
  }): Promise<boolean>;
  /** Mark a claimed event as applied. Optional for stores without claim tracking. */
  finishEvent?(eventId: string): Promise<void>;
  /** Drop an unfinished claim so the provider retry is processed. */
  releaseEvent?(eventId: string): Promise<void>;
}

export interface WebhookResult {
  status: number;
  body: { ok: boolean; duplicate?: boolean; error?: string };
}

/**
 * The Supabase user id for an event. RevenueCat can report an anonymous
 * app_user_id while the Supabase id is only in aliases or original_app_user_id.
 */
export function resolveEventUserId(event: RevenueCatEvent): string | null {
  const direct = asUuid(event.appUserId);
  if (direct) return direct;
  for (const alias of event.aliases ?? []) {
    const candidate = asUuid(alias);
    if (candidate) return candidate;
  }
  return null;
}

async function applyForUser(
  store: PremiumStore,
  event: RevenueCatEvent,
  userId: string,
  isPremium: boolean,
  entitlementId: string,
  expiresFromUserId: string | null = null,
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
    expiresFromUserId,
  });
}

async function applyEvent(
  store: PremiumStore,
  event: RevenueCatEvent,
  entitlementId: string,
  nowMs?: number,
): Promise<void> {
  if (event.type === 'TRANSFER') {
    const sources = event.transferredFrom
      .map((fromId) => asUuid(fromId))
      .filter((id): id is string => id != null);
    for (const userId of sources) {
      await applyForUser(store, event, userId, false, entitlementId);
    }
    const destinations = event.transferredTo.length > 0
      ? event.transferredTo
      : event.appUserId
        ? [event.appUserId]
        : [];
    for (const toId of destinations) {
      const userId = asUuid(toId);
      if (!userId) continue;
      const grant = event.expirationAt == null || Date.parse(event.expirationAt) > (nowMs ?? Date.now());
      // Transfer events carry no expiration. Copy it from the source diner so
      // the destination still lapses on time.
      await applyForUser(store, event, userId, grant, entitlementId, sources[0] ?? null);
    }
    return;
  }

  const userId = resolveEventUserId(event);
  if (!userId) return;

  const handled = [
    'INITIAL_PURCHASE',
    'RENEWAL',
    'PRODUCT_CHANGE',
    'UNCANCELLATION',
    'CANCELLATION',
    'EXPIRATION',
    'BILLING_ISSUE',
  ];
  if (!handled.includes(event.type)) return;

  const isPremium = premiumFromEvent(event, entitlementId, nowMs);
  await applyForUser(store, event, userId, isPremium, entitlementId);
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
    appUserId: resolveEventUserId(event),
    environment: event.environment,
  });
  if (!recorded) {
    return { status: 200, body: { ok: true, duplicate: true } };
  }

  try {
    await applyEvent(input.store, event, entitlementId, input.nowMs);
  } catch (error) {
    // The claim is not finished. Release it so the provider retry applies it.
    await input.store.releaseEvent?.(event.id).catch(() => undefined);
    throw error;
  }
  await input.store.finishEvent?.(event.id);
  return { status: 200, body: { ok: true } };
}
