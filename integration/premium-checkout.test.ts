import { createClient } from '@supabase/supabase-js';
import { handleRevenueCatWebhook, type PremiumStore } from '@/lib/premiumLogic/webhookHandler';
import { syncPremiumFromRevenueCat } from '@/lib/premiumLogic/syncPremium';
import { exportUserData } from '@/lib/api';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

function liveStore(): PremiumStore {
  return {
    async recordEvent(input) {
      const { data, error } = await service.rpc('record_revenuecat_event', {
        p_event_id: input.eventId,
        p_event_type: input.eventType,
        p_app_user_id: input.appUserId,
        p_environment: input.environment,
      });
      if (error) throw new Error(error.message);
      return data === true;
    },
    async applyEntitlement(input) {
      const { data, error } = await service.rpc('apply_premium_entitlement', {
        p_user_id: input.userId,
        p_is_premium: input.isPremium,
        p_entitlement: input.entitlement,
        p_expires_at: input.expiresAt,
        p_store: input.store,
        p_environment: input.environment,
        p_event_id: input.eventId,
        p_event_type: input.eventType,
        p_event_at: input.eventAt,
        p_expires_from_user: input.expiresFromUserId ?? null,
      });
      if (error) throw new Error(error.message);
      return data === true;
    },
    async finishEvent(eventId) {
      const { error } = await service.rpc('finish_revenuecat_event', { p_event_id: eventId });
      if (error) throw new Error(error.message);
    },
    async releaseEvent(eventId) {
      const { error } = await service.rpc('release_revenuecat_event', { p_event_id: eventId });
      if (error) throw new Error(error.message);
    },
  };
}

describe('premium checkout server', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('keeps subscription rows owner-readable and webhook events server-only', async () => {
    const owner = await createTestUser('Austin');
    const other = await createTestUser('Dallas');
    created.push(owner, other);

    const grant = await service.rpc('apply_premium_entitlement', {
      p_user_id: owner.id,
      p_is_premium: true,
      p_entitlement: 'premium',
      p_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      p_store: 'APP_STORE',
      p_environment: 'SANDBOX',
      p_event_id: `seed-${owner.id}`,
      p_event_type: 'INITIAL_PURCHASE',
      p_event_at: new Date().toISOString(),
    });
    expect(grant.error).toBeNull();

    const own = await owner.client.rpc('get_my_subscription');
    expect(own.error).toBeNull();
    const ownRow = Array.isArray(own.data) ? own.data[0] : own.data;
    expect(ownRow?.is_active).toBe(true);
    expect(ownRow).not.toHaveProperty('receipt');

    const otherRead = await other.client.from('user_subscriptions').select('user_id, entitlement, is_active');
    expect(otherRead.data ?? []).toEqual([]);

    const events = await owner.client.from('revenuecat_webhook_events').select('event_id');
    expect(events.data ?? []).toEqual([]);
    expect(events.error || (events.data ?? []).length === 0).toBeTruthy();

    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const anonSub = await anon.rpc('get_my_subscription');
    expect(anonSub.error).toBeTruthy();
    const dinerApply = await owner.client.rpc('apply_premium_entitlement', {
      p_user_id: owner.id,
      p_is_premium: true,
      p_entitlement: 'premium',
      p_expires_at: null,
      p_store: 'APP_STORE',
      p_environment: 'SANDBOX',
      p_event_id: 'forged',
      p_event_type: 'INITIAL_PURCHASE',
      p_event_at: new Date().toISOString(),
    });
    expect(dinerApply.error).toBeTruthy();
  });

  it('rejects a bad webhook secret and applies each event type idempotently', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const store = liveStore();

    const denied = await handleRevenueCatWebhook({
      authorization: 'wrong',
      secret: 'test-webhook-secret',
      payload: {
        event: {
          id: `deny-${diner.id}`,
          type: 'INITIAL_PURCHASE',
          app_user_id: diner.id,
          entitlement_ids: ['premium'],
          expiration_at_ms: Date.now() + 86_400_000,
          environment: 'SANDBOX',
        },
      },
      store,
    });
    expect(denied.status).toBe(401);

    const purchase = {
      event: {
        id: `buy-${diner.id}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: diner.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: Date.now() + 86_400_000,
        environment: 'SANDBOX',
        store: 'APP_STORE',
      },
    };
    const first = await handleRevenueCatWebhook({
      authorization: 'test-webhook-secret',
      secret: 'test-webhook-secret',
      payload: purchase,
      store,
    });
    const second = await handleRevenueCatWebhook({
      authorization: 'test-webhook-secret',
      secret: 'test-webhook-secret',
      payload: purchase,
      store,
    });
    expect(first.status).toBe(200);
    expect(second.body.duplicate).toBe(true);

    const { data: premium } = await service.from('users').select('is_premium').eq('id', diner.id).single();
    expect(premium?.is_premium).toBe(true);

    for (const type of ['RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'CANCELLATION', 'BILLING_ISSUE'] as const) {
      const result = await handleRevenueCatWebhook({
        authorization: 'test-webhook-secret',
        secret: 'test-webhook-secret',
        payload: {
          event: {
            id: `${type}-${diner.id}`,
            type,
            app_user_id: diner.id,
            entitlement_ids: ['premium'],
            expiration_at_ms: Date.now() + 86_400_000,
            environment: 'PRODUCTION',
            store: 'PLAY_STORE',
          },
        },
        store,
      });
      expect(result.status).toBe(200);
      const { data: still } = await service.from('users').select('is_premium').eq('id', diner.id).single();
      expect(still?.is_premium).toBe(true);
    }
  });

  it('ignores a late expiration after a later renewal', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const store = liveStore();
    const later = Date.now() + 7 * 86_400_000;
    const earlier = Date.now() + 86_400_000;

    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: `renew-${diner.id}`,
          type: 'RENEWAL',
          app_user_id: diner.id,
          entitlement_ids: ['premium'],
          expiration_at_ms: later,
          environment: 'SANDBOX',
        },
      },
      store,
    });
    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: `expire-${diner.id}`,
          type: 'EXPIRATION',
          app_user_id: diner.id,
          entitlement_ids: ['premium'],
          expiration_at_ms: earlier,
          environment: 'SANDBOX',
        },
      },
      store,
    });
    const { data } = await service.from('users').select('is_premium').eq('id', diner.id).single();
    expect(data?.is_premium).toBe(true);
  });

  it('moves premium on transfer and includes the subscription in export', async () => {
    const from = await createTestUser('Austin');
    const to = await createTestUser('Dallas');
    created.push(from, to);
    const store = liveStore();

    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: `from-buy-${from.id}`,
          type: 'INITIAL_PURCHASE',
          app_user_id: from.id,
          entitlement_ids: ['premium'],
          expiration_at_ms: Date.now() + 86_400_000,
          environment: 'SANDBOX',
        },
      },
      store,
    });
    await handleRevenueCatWebhook({
      authorization: 'secret',
      secret: 'secret',
      payload: {
        event: {
          id: `xfer-${from.id}`,
          type: 'TRANSFER',
          transferred_from: [from.id],
          transferred_to: [to.id],
          app_user_id: to.id,
          entitlement_ids: ['premium'],
          expiration_at_ms: Date.now() + 86_400_000,
          environment: 'SANDBOX',
        },
      },
      store,
    });

    const { data: fromRow } = await service.from('users').select('is_premium').eq('id', from.id).single();
    const { data: toRow } = await service.from('users').select('is_premium').eq('id', to.id).single();
    expect(fromRow?.is_premium).toBe(false);
    expect(toRow?.is_premium).toBe(true);

    await useApiAs(to);
    const exported = await exportUserData(to.id);
    expect(exported.subscription?.is_active).toBe(true);
    expect(exported.subscription).not.toHaveProperty('receipt');
  });

  it('syncs premium from a mocked RevenueCat subscriber and ignores a client flag', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          subscriber: {
            entitlements: {
              premium: { expires_date: new Date(Date.now() + 86_400_000).toISOString() },
            },
          },
        }),
        { status: 200 },
      );

    const result = await syncPremiumFromRevenueCat({
      userId: diner.id,
      secretApiKey: 'sk_test_mock',
      store: liveStore(),
      fetchImpl,
      clientPremiumFlag: false,
    });
    expect(result.body.is_premium).toBe(true);
    const { data } = await service.from('users').select('is_premium').eq('id', diner.id).single();
    expect(data?.is_premium).toBe(true);

    const expiredFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          subscriber: {
            entitlements: {
              premium: { expires_date: '2020-01-01T00:00:00Z' },
            },
          },
        }),
        { status: 200 },
      );
    const expired = await syncPremiumFromRevenueCat({
      userId: diner.id,
      secretApiKey: 'sk_test_mock',
      store: liveStore(),
      fetchImpl: expiredFetch,
      clientPremiumFlag: true,
    });
    expect(expired.body.is_premium).toBe(false);
  });

  it('rejects an anonymous webhook function call and a forged sync-premium flag', async () => {
    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const webhook = await anon.functions.invoke('revenuecat-webhook', {
      body: { event: { id: 'anon', type: 'INITIAL_PURCHASE' } },
    });
    expect(webhook.error || webhook.data?.ok === false).toBeTruthy();

    const diner = await createTestUser('Austin');
    created.push(diner);
    const sync = await diner.client.functions.invoke('sync-premium', {
      body: { is_premium: true, isPremium: true },
    });
    const { data } = await service.from('users').select('is_premium').eq('id', diner.id).single();
    expect(data?.is_premium).toBe(false);
    expect(sync.data?.is_premium === true).toBe(false);
  });
});
