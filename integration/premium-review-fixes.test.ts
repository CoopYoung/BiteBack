import { createClient } from '@supabase/supabase-js';
import { handleRevenueCatWebhook, type PremiumStore } from '@/lib/premiumLogic/webhookHandler';
import { createTestUser, removeUser, service, signOutApi, type TestUser } from './helpers';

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

async function deliver(payload: unknown, store: PremiumStore = liveStore()) {
  return handleRevenueCatWebhook({ authorization: 'secret', secret: 'secret', payload, store });
}

async function isPremium(userId: string): Promise<boolean> {
  const { data } = await service.from('users').select('is_premium').eq('id', userId).single();
  return data?.is_premium === true;
}

async function tier(user: TestUser): Promise<{ tier: string; daily_cap: number }> {
  const { data, error } = await user.client.rpc('get_my_scan_quota');
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return row as { tier: string; daily_cap: number };
}

const HOUR = 3_600_000;

describe('premium review fixes (server)', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  async function diner() {
    const user = await createTestUser('Austin');
    created.push(user);
    return user;
  }

  it('does not let a client grant itself premium or write subscription rows', async () => {
    const user = await diner();
    const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

    await user.client.from('users').update({ is_premium: true }).eq('id', user.id);
    expect(await isPremium(user.id)).toBe(false);

    const insert = await user.client.from('user_subscriptions').insert({ user_id: user.id, is_active: true });
    expect(insert.error).toBeTruthy();
    const update = await user.client.from('user_subscriptions').update({ is_active: true }).eq('user_id', user.id);
    expect(update.error).toBeTruthy();

    for (const client of [user.client, anon]) {
      const apply = await client.rpc('apply_premium_entitlement', {
        p_user_id: user.id,
        p_is_premium: true,
        p_entitlement: 'premium',
        p_expires_at: null,
        p_store: null,
        p_environment: null,
        p_event_id: 'forged',
        p_event_type: 'INITIAL_PURCHASE',
        p_event_at: new Date().toISOString(),
      });
      expect(apply.error).toBeTruthy();
      const finish = await client.rpc('finish_revenuecat_event', { p_event_id: 'x' });
      expect(finish.error).toBeTruthy();
      const release = await client.rpc('release_revenuecat_event', { p_event_id: 'x' });
      expect(release.error).toBeTruthy();
      const record = await client.rpc('record_revenuecat_event', {
        p_event_id: 'forged',
        p_event_type: 'INITIAL_PURCHASE',
        p_app_user_id: user.id,
        p_environment: 'SANDBOX',
      });
      expect(record.error).toBeTruthy();
    }
    expect(await isPremium(user.id)).toBe(false);
  });

  it('ignores an older purchase event that arrives after a newer expiration', async () => {
    const user = await diner();
    const now = Date.now();
    await deliver({
      event: {
        id: `exp-${user.id}`,
        type: 'EXPIRATION',
        app_user_id: user.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: now - HOUR,
        event_timestamp_ms: now - HOUR,
      },
    });
    expect(await isPremium(user.id)).toBe(false);

    await deliver({
      event: {
        id: `late-buy-${user.id}`,
        type: 'RENEWAL',
        app_user_id: user.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: now + 24 * HOUR,
        event_timestamp_ms: now - 5 * HOUR,
      },
    });
    expect(await isPremium(user.id)).toBe(false);
  });

  it('revokes premium on a refund cancellation while the paid period is still open', async () => {
    const user = await diner();
    const now = Date.now();
    await deliver({
      event: {
        id: `buy-${user.id}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: user.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: now + 30 * 24 * HOUR,
        event_timestamp_ms: now - HOUR,
      },
    });
    expect(await isPremium(user.id)).toBe(true);

    await deliver({
      event: {
        id: `refund-${user.id}`,
        type: 'CANCELLATION',
        cancel_reason: 'CUSTOMER_SUPPORT',
        app_user_id: user.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: now + 30 * 24 * HOUR,
        event_timestamp_ms: now,
      },
    });
    expect(await isPremium(user.id)).toBe(false);
    expect((await tier(user)).tier).toBe('free');
  });

  it('retries an event whose apply failed instead of dropping it as a duplicate', async () => {
    const user = await diner();
    const real = liveStore();
    let fail = true;
    const flaky: PremiumStore = {
      ...real,
      async applyEntitlement(input) {
        if (fail) {
          fail = false;
          throw new Error('temporary apply failure');
        }
        return real.applyEntitlement(input);
      },
    };
    const payload = {
      event: {
        id: `flaky-${user.id}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: user.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: Date.now() + 24 * HOUR,
        event_timestamp_ms: Date.now(),
      },
    };
    await expect(deliver(payload, flaky)).rejects.toThrow('temporary apply failure');
    expect(await isPremium(user.id)).toBe(false);
    const retry = await deliver(payload, flaky);
    expect(retry.body.duplicate).toBeUndefined();
    expect(await isPremium(user.id)).toBe(true);
    const duplicate = await deliver(payload, flaky);
    expect(duplicate.body.duplicate).toBe(true);
  });

  it('links an anonymous purchase to the Supabase id in aliases', async () => {
    const user = await diner();
    await deliver({
      event: {
        id: `alias-${user.id}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: '$RCAnonymousID:abc',
        original_app_user_id: '$RCAnonymousID:abc',
        aliases: ['$RCAnonymousID:abc', user.id],
        entitlement_ids: ['premium'],
        expiration_at_ms: Date.now() + 24 * HOUR,
        event_timestamp_ms: Date.now(),
      },
    });
    expect(await isPremium(user.id)).toBe(true);
  });

  it('copies the source expiration on transfer so the destination lapses', async () => {
    const from = await diner();
    const to = await diner();
    const expires = Date.now() + 24 * HOUR;
    await deliver({
      event: {
        id: `buy-${from.id}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: from.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: expires,
        event_timestamp_ms: Date.now() - HOUR,
      },
    });
    await deliver({
      event: {
        id: `xfer-${from.id}`,
        type: 'TRANSFER',
        transferred_from: [from.id],
        transferred_to: [to.id],
        event_timestamp_ms: Date.now(),
      },
    });
    expect(await isPremium(from.id)).toBe(false);
    expect(await isPremium(to.id)).toBe(true);
    const { data } = await service.from('user_subscriptions').select('expires_at').eq('user_id', to.id).single();
    expect(data?.expires_at).toBeTruthy();
    expect(Math.abs(Date.parse(data!.expires_at as string) - expires)).toBeLessThan(1000);
  });

  it('drops the scan quota to free once the stored expiration has passed', async () => {
    const user = await diner();
    await deliver({
      event: {
        id: `buy-${user.id}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: user.id,
        entitlement_ids: ['premium'],
        expiration_at_ms: Date.now() + 24 * HOUR,
        event_timestamp_ms: Date.now(),
      },
    });
    const active = await tier(user);
    expect(active.tier).toBe('premium');
    expect(active.daily_cap).toBe(100);

    // Expiration webhook has not arrived, but the stored period has ended.
    const past = await service
      .from('user_subscriptions')
      .update({ expires_at: new Date(Date.now() - HOUR).toISOString() })
      .eq('user_id', user.id);
    expect(past.error).toBeNull();
    expect(await isPremium(user.id)).toBe(true);
    const lapsed = await tier(user);
    expect(lapsed.tier).toBe('free');
    expect(lapsed.daily_cap).toBe(10);
  });

  it('keeps a manually granted premium diner with no subscription row on premium', async () => {
    const user = await diner();
    await service.from('users').update({ is_premium: true }).eq('id', user.id);
    expect((await tier(user)).tier).toBe('premium');
  });
});
