import { parseRevenueCatEvent, premiumFromEvent } from '@/lib/premiumLogic/entitlement';
import {
  handleRevenueCatWebhook,
  resolveEventUserId,
  type PremiumStore,
} from '@/lib/premiumLogic/webhookHandler';
import { syncPremiumFromRevenueCat } from '@/lib/premiumLogic/syncPremium';

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function memoryStore(options: { failApplyOnce?: boolean } = {}) {
  const finished = new Set<string>();
  const claimed = new Set<string>();
  const applied: Array<{ userId: string; isPremium: boolean; eventType: string; expiresFromUserId?: string | null }> = [];
  let failNext = options.failApplyOnce ?? false;
  const store: PremiumStore & { applied: typeof applied; finished: Set<string> } = {
    applied,
    finished,
    async recordEvent(input) {
      if (finished.has(input.eventId) || claimed.has(input.eventId)) return false;
      claimed.add(input.eventId);
      return true;
    },
    async applyEntitlement(input) {
      if (failNext) {
        failNext = false;
        throw new Error('apply failed');
      }
      applied.push({
        userId: input.userId,
        isPremium: input.isPremium,
        eventType: input.eventType,
        expiresFromUserId: input.expiresFromUserId ?? null,
      });
      return input.isPremium;
    },
    async finishEvent(eventId) {
      claimed.delete(eventId);
      finished.add(eventId);
    },
    async releaseEvent(eventId) {
      claimed.delete(eventId);
    },
  };
  return store;
}

function refundPayload(id: string) {
  return {
    event: {
      id,
      type: 'CANCELLATION',
      cancel_reason: 'CUSTOMER_SUPPORT',
      app_user_id: USER,
      entitlement_ids: ['premium'],
      expiration_at_ms: Date.now() + 86_400_000,
      event_timestamp_ms: Date.now(),
      environment: 'PRODUCTION',
    },
  };
}

describe('premium review fixes: refunds', () => {
  it('revokes premium on a refund cancellation even when the period end is in the future', async () => {
    const event = parseRevenueCatEvent(refundPayload('refund-1'));
    expect(event?.cancelReason).toBe('CUSTOMER_SUPPORT');
    expect(premiumFromEvent(event!, 'premium')).toBe(false);

    const store = memoryStore();
    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: refundPayload('refund-1'),
      store,
    });
    expect(store.applied).toEqual([
      expect.objectContaining({ userId: USER, isPremium: false, eventType: 'CANCELLATION' }),
    ]);
  });

  it('still keeps premium after a voluntary cancellation before the period ends', () => {
    const event = parseRevenueCatEvent({
      event: {
        id: 'cancel-1',
        type: 'CANCELLATION',
        cancel_reason: 'UNSUBSCRIBE',
        app_user_id: USER,
        expiration_at_ms: Date.now() + 86_400_000,
      },
    });
    expect(premiumFromEvent(event!, 'premium')).toBe(true);
  });
});

describe('premium review fixes: account linking', () => {
  it('uses the Supabase id from aliases when app_user_id is anonymous', async () => {
    const event = parseRevenueCatEvent({
      event: {
        id: 'alias-1',
        type: 'INITIAL_PURCHASE',
        app_user_id: '$RCAnonymousID:abc',
        original_app_user_id: '$RCAnonymousID:abc',
        aliases: ['$RCAnonymousID:abc', USER],
      },
    });
    expect(resolveEventUserId(event!)).toBe(USER);

    const store = memoryStore();
    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: 'alias-1',
          type: 'INITIAL_PURCHASE',
          app_user_id: '$RCAnonymousID:abc',
          aliases: ['$RCAnonymousID:abc', USER],
          entitlement_ids: ['premium'],
          expiration_at_ms: Date.now() + 86_400_000,
        },
      },
      store,
    });
    expect(store.applied.map((entry) => entry.userId)).toEqual([USER]);
  });

  it('passes the source diner on transfer so the expiration can be copied', async () => {
    const store = memoryStore();
    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: 'xfer-1',
          type: 'TRANSFER',
          transferred_from: [USER],
          transferred_to: [OTHER],
        },
      },
      store,
    });
    expect(store.applied).toEqual([
      expect.objectContaining({ userId: USER, isPremium: false }),
      expect.objectContaining({ userId: OTHER, isPremium: true, expiresFromUserId: USER }),
    ]);
  });
});

describe('premium review fixes: idempotency after a failed apply', () => {
  it('releases the claim when apply fails so the retry is applied', async () => {
    const store = memoryStore({ failApplyOnce: true });
    const payload = {
      event: {
        id: 'retry-1',
        type: 'INITIAL_PURCHASE',
        app_user_id: USER,
        entitlement_ids: ['premium'],
        expiration_at_ms: Date.now() + 86_400_000,
      },
    };
    await expect(
      handleRevenueCatWebhook({ authorization: 'secret', secret: 'secret', payload, store }),
    ).rejects.toThrow('apply failed');
    const retry = await handleRevenueCatWebhook({ authorization: 'secret', secret: 'secret', payload, store });
    expect(retry.body.duplicate).toBeUndefined();
    expect(store.applied).toHaveLength(1);
    const again = await handleRevenueCatWebhook({ authorization: 'secret', secret: 'secret', payload, store });
    expect(again.body.duplicate).toBe(true);
    expect(store.applied).toHaveLength(1);
  });
});

describe('premium review fixes: sync ordering', () => {
  it('does not apply a snapshot when a newer webhook landed while it was in flight', async () => {
    const applied: boolean[] = [];
    const started = Date.now();
    const result = await syncPremiumFromRevenueCat({
      userId: USER,
      secretApiKey: 'sk_test',
      nowMs: started,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ subscriber: { entitlements: { premium: { expires_date: '2099-01-01T00:00:00Z' } } } }),
          { status: 200 },
        ),
      store: {
        async readLastEventAt() {
          return new Date(started + 5_000).toISOString();
        },
        async applyEntitlement(input) {
          applied.push(input.isPremium);
          return input.isPremium;
        },
      },
    });
    expect(result.status).toBe(200);
    expect(applied).toEqual([]);
  });
});
