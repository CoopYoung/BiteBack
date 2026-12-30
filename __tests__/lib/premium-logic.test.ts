import { parseRevenueCatEvent, parseSubscriberSnapshot, premiumFromEvent } from '@/lib/premiumLogic/entitlement';
import { handleRevenueCatWebhook, type PremiumStore } from '@/lib/premiumLogic/webhookHandler';
import { syncPremiumFromRevenueCat } from '@/lib/premiumLogic/syncPremium';
import { readWebhookSecret, timingSafeEqual } from '@/lib/premiumLogic/timingSafeEqual';

function memoryStore(): PremiumStore & { events: string[]; applied: Array<{ userId: string; isPremium: boolean; eventType: string }> } {
  const events: string[] = [];
  const applied: Array<{ userId: string; isPremium: boolean; eventType: string }> = [];
  return {
    events,
    applied,
    async recordEvent(input) {
      if (events.includes(input.eventId)) return false;
      events.push(input.eventId);
      return true;
    },
    async applyEntitlement(input) {
      applied.push({ userId: input.userId, isPremium: input.isPremium, eventType: input.eventType });
      return input.isPremium;
    },
  };
}

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

describe('webhook auth', () => {
  it('compares secrets in constant time and accepts a Bearer prefix', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(readWebhookSecret('Bearer secret-value', 'secret-value')).toBe(true);
    expect(readWebhookSecret('secret-value', 'secret-value')).toBe(true);
    expect(readWebhookSecret('nope', 'secret-value')).toBe(false);
  });
});

describe('revenuecat webhook handler', () => {
  it('fails closed when the webhook secret is unset', async () => {
    const store = memoryStore();
    const result = await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: '',
      payload: { event: { id: 'evt-1', type: 'TEST', app_user_id: USER } },
      store,
    });
    expect(result.status).toBe(503);
  });

  it('rejects a payload without an event id', async () => {
    const store = memoryStore();
    const result = await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: { event: { type: 'INITIAL_PURCHASE' } },
      store,
    });
    expect(result.status).toBe(400);
  });

  it('ignores anonymous RevenueCat ids', async () => {
    const store = memoryStore();
    const result = await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: 'evt-anon',
          type: 'INITIAL_PURCHASE',
          app_user_id: '$RCAnonymousID:abc',
          entitlement_ids: ['premium'],
        },
      },
      store,
    });
    expect(result.status).toBe(200);
    expect(store.applied).toHaveLength(0);
  });

  it('rejects a bad Authorization header', async () => {
    const store = memoryStore();
    const result = await handleRevenueCatWebhook({
      authorization: 'wrong',
      secret: 'right',
      payload: { event: { id: 'evt-1', type: 'INITIAL_PURCHASE', app_user_id: USER } },
      store,
    });
    expect(result.status).toBe(401);
    expect(store.applied).toHaveLength(0);
  });

  it('is idempotent by event id', async () => {
    const store = memoryStore();
    const payload = {
      event: {
        id: 'evt-dup',
        type: 'INITIAL_PURCHASE',
        app_user_id: USER,
        entitlement_ids: ['premium'],
        expiration_at_ms: Date.now() + 86_400_000,
        environment: 'SANDBOX',
      },
    };
    const first = await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload,
      store,
    });
    const second = await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload,
      store,
    });
    expect(first.body.ok).toBe(true);
    expect(second.body.duplicate).toBe(true);
    expect(store.applied).toHaveLength(1);
  });

  it.each([
    ['INITIAL_PURCHASE', true],
    ['RENEWAL', true],
    ['PRODUCT_CHANGE', true],
    ['UNCANCELLATION', true],
    ['CANCELLATION', true],
    ['BILLING_ISSUE', true],
    ['EXPIRATION', false],
  ] as const)('handles %s', async (type, premium) => {
    const store = memoryStore();
    const result = await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: `evt-${type}`,
          type,
          app_user_id: USER,
          entitlement_ids: ['premium'],
          expiration_at_ms: type === 'EXPIRATION' ? Date.now() - 1000 : Date.now() + 86_400_000,
          environment: 'PRODUCTION',
          store: 'APP_STORE',
        },
      },
      store,
    });
    expect(result.status).toBe(200);
    expect(store.applied[0]?.isPremium).toBe(premium);
  });

  it('transfers premium from one diner to another', async () => {
    const store = memoryStore();
    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: 'evt-transfer',
          type: 'TRANSFER',
          app_user_id: OTHER,
          transferred_from: [USER],
          transferred_to: [OTHER],
          entitlement_ids: ['premium'],
          expiration_at_ms: Date.now() + 86_400_000,
        },
      },
      store,
    });
    expect(store.applied).toEqual([
      { userId: USER, isPremium: false, eventType: 'TRANSFER' },
      { userId: OTHER, isPremium: true, eventType: 'TRANSFER' },
    ]);
  });
});

describe('subscriber snapshot', () => {
  it('reads the premium entitlement and ignores a missing one', () => {
    const active = parseSubscriberSnapshot(
      {
        subscriber: {
          entitlements: {
            premium: { expires_date: '2099-01-01T00:00:00Z', product_identifier: 'premium_monthly' },
          },
          subscriptions: { premium_monthly: { store: 'app_store', is_sandbox: true } },
        },
      },
      USER,
      'premium',
    );
    expect(active.isPremium).toBe(true);
    expect(active.environment).toBe('SANDBOX');

    const expired = parseSubscriberSnapshot(
      { subscriber: { entitlements: { premium: { expires_date: '2020-01-01T00:00:00Z' } } } },
      USER,
      'premium',
    );
    expect(expired.isPremium).toBe(false);
  });
});

describe('sync premium', () => {
  it('ignores a client premium flag and uses the mocked RevenueCat API', async () => {
    const applied: boolean[] = [];
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          subscriber: {
            entitlements: { premium: { expires_date: '2099-01-01T00:00:00Z' } },
          },
        }),
        { status: 200 },
      );
    const result = await syncPremiumFromRevenueCat({
      userId: USER,
      secretApiKey: 'sk_test',
      entitlementId: 'premium',
      fetchImpl,
      clientPremiumFlag: false,
      store: {
        async applyEntitlement(input) {
          applied.push(input.isPremium);
          return input.isPremium;
        },
      },
    });
    expect(result.body.is_premium).toBe(true);
    expect(applied).toEqual([true]);
  });

  it('fails closed when the REST secret is missing or the provider errors', async () => {
    const missing = await syncPremiumFromRevenueCat({
      userId: USER,
      secretApiKey: '',
      store: { async applyEntitlement() { return false; } },
    });
    expect(missing.status).toBe(503);

    const provider = await syncPremiumFromRevenueCat({
      userId: USER,
      secretApiKey: 'sk_test',
      fetchImpl: async () => new Response('nope', { status: 500 }),
      store: { async applyEntitlement() { return false; } },
    });
    expect(provider.status).toBe(502);
  });
});

describe('event parsing', () => {
  it('keeps cancellation active until expiration', () => {
    const event = parseRevenueCatEvent({
      event: {
        id: 'c1',
        type: 'CANCELLATION',
        app_user_id: USER,
        expiration_at_ms: Date.now() + 10_000,
      },
    });
    expect(event).not.toBeNull();
    if (!event) return;
    expect(premiumFromEvent(event, 'premium')).toBe(true);
  });
});
