export const DEFAULT_PREMIUM_ENTITLEMENT = 'premium';

export const GRANT_EVENT_TYPES = [
  'INITIAL_PURCHASE',
  'RENEWAL',
  'PRODUCT_CHANGE',
  'UNCANCELLATION',
] as const;

export const KEEP_EVENT_TYPES = ['CANCELLATION', 'BILLING_ISSUE'] as const;

export const REVOKE_EVENT_TYPES = ['EXPIRATION'] as const;

export type RevenueCatEnvironment = 'SANDBOX' | 'PRODUCTION';

export interface RevenueCatEvent {
  id: string;
  type: string;
  appUserId: string | null;
  entitlementIds: string[];
  expirationAt: string | null;
  store: string | null;
  environment: RevenueCatEnvironment | null;
  eventAt: string | null;
  transferredFrom: string[];
  transferredTo: string[];
  /** Every App User ID ever used by the subscriber, including the original. */
  aliases: string[];
  cancelReason: string | null;
}

export interface SubscriberEntitlement {
  expiresDate: string | null;
  productIdentifier: string | null;
}

export interface SubscriberSnapshot {
  appUserId: string;
  isPremium: boolean;
  expiresAt: string | null;
  store: string | null;
  environment: RevenueCatEnvironment | null;
  managementUrl: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function msToIso(value: unknown): string | null {
  const ms = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toISOString();
}

function parseEnvironment(value: unknown): RevenueCatEnvironment | null {
  if (value === 'SANDBOX' || value === 'PRODUCTION') return value;
  return null;
}

export function entitlementIdFromEnv(value: string | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : DEFAULT_PREMIUM_ENTITLEMENT;
}

export function parseRevenueCatEvent(payload: unknown): RevenueCatEvent | null {
  const root = asRecord(payload);
  const event = asRecord(root?.event) ?? root;
  if (!event) return null;
  const id = typeof event.id === 'string' ? event.id.trim() : '';
  const type = typeof event.type === 'string' ? event.type.trim() : '';
  if (!id || !type) return null;

  const entitlementIds = Array.isArray(event.entitlement_ids)
    ? event.entitlement_ids.filter((entry): entry is string => typeof entry === 'string')
    : typeof event.entitlement_id === 'string'
      ? [event.entitlement_id]
      : [];

  return {
    id,
    type,
    appUserId: typeof event.app_user_id === 'string' ? event.app_user_id : null,
    entitlementIds,
    expirationAt: msToIso(event.expiration_at_ms) ?? (typeof event.expiration_at === 'string' ? event.expiration_at : null),
    store: typeof event.store === 'string' ? event.store : null,
    environment: parseEnvironment(event.environment),
    eventAt: msToIso(event.event_timestamp_ms) ?? (typeof event.event_timestamp === 'string' ? event.event_timestamp : null),
    transferredFrom: Array.isArray(event.transferred_from)
      ? event.transferred_from.filter((entry): entry is string => typeof entry === 'string')
      : [],
    transferredTo: Array.isArray(event.transferred_to)
      ? event.transferred_to.filter((entry): entry is string => typeof entry === 'string')
      : [],
    aliases: [
      ...(Array.isArray(event.aliases)
        ? event.aliases.filter((entry): entry is string => typeof entry === 'string')
        : []),
      ...(typeof event.original_app_user_id === 'string' ? [event.original_app_user_id] : []),
    ],
    cancelReason: typeof event.cancel_reason === 'string' ? event.cancel_reason.trim().toUpperCase() : null,
  };
}

export function eventTouchesEntitlement(event: RevenueCatEvent, entitlementId: string): boolean {
  if (event.entitlementIds.length === 0) return true;
  return event.entitlementIds.includes(entitlementId);
}

export function premiumFromEvent(
  event: RevenueCatEvent,
  entitlementId: string,
  nowMs: number = Date.now(),
): boolean {
  if (!eventTouchesEntitlement(event, entitlementId) && event.type !== 'TRANSFER') {
    return false;
  }
  if (event.type === 'EXPIRATION') return false;
  // A refund arrives as CANCELLATION with cancel_reason CUSTOMER_SUPPORT.
  // The store has already revoked access, so do not keep premium.
  if (event.type === 'CANCELLATION' && event.cancelReason === 'CUSTOMER_SUPPORT') {
    return false;
  }
  if (event.type === 'CANCELLATION' || event.type === 'BILLING_ISSUE') {
    if (!event.expirationAt) return true;
    return Date.parse(event.expirationAt) > nowMs;
  }
  if ((GRANT_EVENT_TYPES as readonly string[]).includes(event.type)) {
    if (!event.expirationAt) return true;
    return Date.parse(event.expirationAt) > nowMs;
  }
  return false;
}

export function parseSubscriberSnapshot(
  payload: unknown,
  appUserId: string,
  entitlementId: string,
  nowMs: number = Date.now(),
): SubscriberSnapshot {
  const root = asRecord(payload);
  const subscriber = asRecord(root?.subscriber) ?? root;
  const entitlements = asRecord(subscriber?.entitlements);
  const entitlement = asRecord(entitlements?.[entitlementId]);
  const expiresDate =
    typeof entitlement?.expires_date === 'string'
      ? entitlement.expires_date
      : typeof entitlement?.expires_date_ms === 'number'
        ? new Date(entitlement.expires_date_ms).toISOString()
        : null;
  const grace =
    typeof entitlement?.grace_period_expires_date === 'string'
      ? entitlement.grace_period_expires_date
      : null;
  const effectiveExpiry = grace && (!expiresDate || Date.parse(grace) > Date.parse(expiresDate))
    ? grace
    : expiresDate;
  const isPremium = Boolean(entitlement) && (effectiveExpiry == null || Date.parse(effectiveExpiry) > nowMs);

  const subscriptions = asRecord(subscriber?.subscriptions);
  const productId = typeof entitlement?.product_identifier === 'string' ? entitlement.product_identifier : null;
  const product = productId ? asRecord(subscriptions?.[productId]) : null;
  const store = typeof product?.store === 'string' ? product.store : null;
  const environment = product?.is_sandbox === true ? 'SANDBOX' : product ? 'PRODUCTION' : null;
  const managementUrl =
    typeof subscriber?.management_url === 'string' ? subscriber.management_url : null;

  return {
    appUserId,
    isPremium,
    expiresAt: effectiveExpiry,
    store,
    environment,
    managementUrl,
  };
}
