import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';

// Mock expo modules
jest.mock('expo-router', () => ({
  useRouter: jest.fn().mockReturnValue({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() },
}));

// Set env var so auth init doesn't skip
process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';

// Mock supabase — define mock object inside factory to avoid hoisting issues
jest.mock('@/lib/supabase', () => {
  const mockAuth = {
    getSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
    onAuthStateChange: jest.fn().mockReturnValue({
      data: { subscription: { unsubscribe: jest.fn() } },
    }),
    signUp: jest.fn(),
    signInWithPassword: jest.fn(),
    signOut: jest.fn().mockResolvedValue({ error: null }),
    resetPasswordForEmail: jest.fn().mockResolvedValue({ data: {}, error: null }),
    updateUser: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
    setSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
    exchangeCodeForSession: jest.fn().mockResolvedValue({ data: { session: null }, error: null }),
    signInWithOAuth: jest.fn().mockResolvedValue({ data: { url: null }, error: null }),
    signInWithIdToken: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
    getUser: jest.fn().mockResolvedValue({ data: { user: null }, error: null }),
  };
  const mockFrom = jest.fn().mockReturnValue({
    select: jest.fn().mockReturnValue({
      eq: jest.fn().mockReturnValue({
        maybeSingle: jest.fn().mockResolvedValue({ data: null }),
      }),
    }),
    insert: jest.fn().mockResolvedValue({ error: null }),
  });
  const mockRpc = jest.fn().mockResolvedValue({ data: null, error: null });
  return {
    supabase: { auth: mockAuth, from: mockFrom, rpc: mockRpc },
  };
});

import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';

// Get typed references to the mocked functions
const mockAuth = supabase.auth as jest.Mocked<typeof supabase.auth>;
const mockFrom = supabase.from as jest.Mock;
const mockRpc = supabase.rpc as jest.Mock;

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <AuthProvider>{children}</AuthProvider>
);

describe('AuthContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockAuth.getSession as jest.Mock).mockResolvedValue({
      data: { session: null },
      error: null,
    });
    (mockAuth.onAuthStateChange as jest.Mock).mockReturnValue({
      data: { subscription: { unsubscribe: jest.fn() } },
    });
    (mockAuth.signOut as jest.Mock).mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({ data: null }),
        }),
      }),
      insert: jest.fn().mockResolvedValue({ error: null }),
    });
    mockRpc.mockResolvedValue({ data: null, error: null });
  });

  it('starts loading then resolves to signed out', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.isSignedIn).toBe(false);
    expect(result.current.user).toBeNull();
  });

  it('throws when used outside AuthProvider', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      renderHook(() => useAuth());
    }).toThrow('useAuth must be used within AuthProvider');

    spy.mockRestore();
  });

  it('signOut clears user and calls supabase', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.signOut();
    });

    expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
    expect(result.current.user).toBeNull();
  });

  it('keeps the chosen username when a listener read finishes after signup', async () => {
    let onAuthChange: (event: string, session: { user: { id: string; email: string } }) => void =
      () => {};
    (mockAuth.onAuthStateChange as jest.Mock).mockImplementation((callback) => {
      onAuthChange = callback;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    });

    let releaseStaleRead: (value: {
      data: { id: string; username: string; display_name: string };
      error: null;
    }) => void = () => {};
    const staleRead = new Promise<{
      data: { id: string; username: string; display_name: string };
      error: null;
    }>((resolve) => {
      releaseStaleRead = resolve;
    });
    let readCount = 0;

    (mockAuth.signUp as jest.Mock).mockImplementation(async () => {
      onAuthChange('SIGNED_IN', { user: { id: 'u1', email: 'ada@biteback.test' } });
      return {
        data: { user: { id: 'u1', email: 'ada@biteback.test' } },
        error: null,
      };
    });

    const chosen = { id: 'u1', username: 'chosenname', display_name: 'chosenname' };
    mockRpc.mockImplementation(() => {
      readCount += 1;
      if (readCount === 1) return staleRead;
      return Promise.resolve({ data: chosen, error: null });
    });
    mockFrom.mockImplementation(() => ({
      insert: () =>
        Promise.resolve({
          error: { code: '23505', message: 'duplicate key value violates unique constraint' },
        }),
      update: () => ({
        eq: () => Promise.resolve({ error: null }),
      }),
    }));

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.signUp('ada@biteback.test', 'password123', 'chosenname');
      releaseStaleRead({
        data: { id: 'u1', username: 'ada', display_name: 'ada' },
        error: null,
      });
      await staleRead;
    });

    expect(result.current.user?.username).toBe('chosenname');
    expect(result.current.user?.display_name).toBe('chosenname');
  });

  it('rejects an objectionable signup username before creating an account', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await expect(
      result.current.signUp('ada@biteback.test', 'password123', 'kill yourself')
    ).rejects.toThrow('This text is not allowed');
    expect(mockAuth.signUp).not.toHaveBeenCalled();
  });

  it('signIn calls signInWithPassword', async () => {
    (mockAuth.signInWithPassword as jest.Mock).mockResolvedValue({
      data: { user: { id: 'u1' }, session: {} },
      error: null,
    });
    mockRpc.mockResolvedValue({
      data: { id: 'u1', username: 'test', display_name: 'Test' },
      error: null,
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.signIn('test@test.com', 'password123');
    });

    expect(mockAuth.signInWithPassword).toHaveBeenCalledWith({
      email: 'test@test.com',
      password: 'password123',
    });
  });

  it('requests a reset email without signing in', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.requestPasswordReset('  test@test.com  ');
    });

    expect(mockAuth.resetPasswordForEmail).toHaveBeenCalledWith('test@test.com', undefined);
    expect(result.current.isSignedIn).toBe(false);
  });

  it('exchanges a Google PKCE callback for a session', async () => {
    (mockAuth.signInWithOAuth as jest.Mock).mockResolvedValue({
      data: { url: 'https://example.supabase.co/auth/v1/authorize' },
      error: null,
    });
    const WebBrowser = require('expo-web-browser') as { openAuthSessionAsync: jest.Mock };
    WebBrowser.openAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'biteback://auth/callback?code=pkce-code',
    });
    (mockAuth.exchangeCodeForSession as jest.Mock).mockResolvedValue({
      data: { session: { user: { id: 'u1', email: 'ada@biteback.test' } } },
      error: null,
    });
    (mockAuth.getSession as jest.Mock)
      .mockResolvedValueOnce({ data: { session: null }, error: null })
      .mockResolvedValue({
        data: { session: { user: { id: 'u1', email: 'ada@biteback.test' } } },
        error: null,
      });
    mockRpc.mockResolvedValue({
      data: { id: 'u1', username: 'ada', display_name: 'Ada' },
      error: null,
    });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.signInWithGoogle();
    });

    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('pkce-code');
    expect(result.current.user?.username).toBe('ada');
  });

  it('does not sign in with Google during a demo session', async () => {
    const previous = process.env.EXPO_PUBLIC_DEMO;
    process.env.EXPO_PUBLIC_DEMO = '1';
    try {
      const { result } = renderHook(() => useAuth(), { wrapper });
      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
      await expect(result.current.signInWithGoogle()).rejects.toThrow(
        'Sample session does not sign in with Apple or Google.',
      );
    } finally {
      process.env.EXPO_PUBLIC_DEMO = previous;
    }
  });

  const emitLink = async (url: string) => {
    const Linking = require('expo-linking') as { addEventListener: jest.Mock };
    const calls = Linking.addEventListener.mock.calls;
    const handler = calls[calls.length - 1][1] as (event: { url: string }) => void;
    await act(async () => {
      handler({ url });
    });
  };

  it('holds a PKCE password recovery code on the new-password screen', async () => {
    (mockAuth.exchangeCodeForSession as jest.Mock).mockResolvedValue({
      data: { session: { user: { id: 'u1', email: 'ada@biteback.test' } }, redirectType: 'PASSWORD_RECOVERY' },
      error: null,
    });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await emitLink('https://biteback.example/?code=recovery-code');

    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('recovery-code');
    await waitFor(() => {
      expect(result.current.needsPasswordReset).toBe(true);
    });
  });

  it('does not treat an OAuth PKCE code as password recovery', async () => {
    (mockAuth.exchangeCodeForSession as jest.Mock).mockResolvedValue({
      data: { session: { user: { id: 'u1', email: 'ada@biteback.test' } }, redirectType: null },
      error: null,
    });
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await emitLink('biteback://auth/callback?code=oauth-code');

    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('oauth-code');
    expect(result.current.needsPasswordReset).toBe(false);
  });

  it('ignores implicit session tokens that are not from a recovery link', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    (mockAuth.setSession as jest.Mock).mockClear();

    await emitLink('biteback://auth/callback#access_token=attacker&refresh_token=attacker');
    await emitLink('https://biteback.example/#access_token=attacker&refresh_token=attacker&type=signup');

    expect(mockAuth.setSession).not.toHaveBeenCalled();
  });

  it('ignores a PKCE code that is not from our redirect path', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    (mockAuth.exchangeCodeForSession as jest.Mock).mockClear();

    await emitLink('biteback://scan?code=stolen-code');

    expect(mockAuth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('creates a neutral profile when the provider name fails the profile text check', async () => {
    (mockAuth.getSession as jest.Mock).mockResolvedValue({
      data: { session: { user: { id: 'abcdef12-3456-7890-abcd-ef1234567890', email: 'x@biteback.test' } } },
      error: null,
    });
    const insert = jest
      .fn()
      .mockResolvedValueOnce({ error: { code: 'P0001', message: 'This text is not allowed. Remove offensive language and try again.' } })
      .mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({ insert });
    let reads = 0;
    mockRpc.mockImplementation(async () => {
      reads += 1;
      if (reads === 1) return { data: null, error: null };
      return {
        data: { id: 'abcdef12-3456-7890-abcd-ef1234567890', username: 'diner_abcdef12', display_name: 'diner_abcdef12' },
        error: null,
      };
    });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert).toHaveBeenLastCalledWith({
      id: 'abcdef12-3456-7890-abcd-ef1234567890',
      username: 'diner_abcdef12',
      display_name: 'diner_abcdef12',
    });
    expect(result.current.user?.username).toBe('diner_abcdef12');
  });

  it('saves a new password after a recovery link', async () => {
    let onAuthChange: (event: string, session: null) => void = () => {};
    (mockAuth.onAuthStateChange as jest.Mock).mockImplementation((callback) => {
      onAuthChange = callback;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    act(() => {
      onAuthChange('PASSWORD_RECOVERY', null);
    });
    expect(result.current.needsPasswordReset).toBe(true);

    await act(async () => {
      await result.current.updatePassword('newpassword');
    });

    expect(mockAuth.updateUser).toHaveBeenCalledWith({ password: 'newpassword' });
    expect(result.current.needsPasswordReset).toBe(false);
  });
});
