import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import { fetchMySubscription, syncPremium } from '@/lib/api';

jest.mock('@/lib/demo', () => ({
  isDemoMode: jest.fn(() => false),
  demoFetchSubscription: jest.fn(),
  demoSyncPremium: jest.fn(),
  demoPurchasePremium: jest.fn(),
  demoRestorePremium: jest.fn(),
}));

beforeEach(() => {
  resetSupabaseMocks();
});

describe('fetchMySubscription', () => {
  it('returns the owner subscription row', async () => {
    mockSupabase.rpc.mockResolvedValue({
      data: [
        {
          entitlement: 'premium',
          is_active: true,
          expires_at: '2099-01-01T00:00:00Z',
          store: 'APP_STORE',
          environment: 'SANDBOX',
          last_event_type: 'RENEWAL',
          last_event_at: '2026-12-30T00:00:00Z',
        },
      ],
      error: null,
    });
    await expect(fetchMySubscription()).resolves.toMatchObject({
      entitlement: 'premium',
      isActive: true,
      store: 'APP_STORE',
    });
  });

  it('throws when the RPC fails', async () => {
    mockSupabase.rpc.mockResolvedValue({ data: null, error: { message: 'nope' } });
    await expect(fetchMySubscription()).rejects.toThrow('Failed to load subscription');
  });
});

describe('syncPremium', () => {
  it('reads the server flag and ignores nothing from the client body', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { ok: true, is_premium: true, expires_at: '2099-01-01T00:00:00Z' },
      error: null,
    });
    await expect(syncPremium()).resolves.toEqual({
      isPremium: true,
      expiresAt: '2099-01-01T00:00:00Z',
    });
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('sync-premium', { body: {} });
  });

  it('throws when sync fails', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { ok: false, error: 'unavailable' },
      error: null,
    });
    await expect(syncPremium()).rejects.toThrow('Failed to sync premium');
  });
});
