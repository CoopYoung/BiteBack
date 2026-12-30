import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import * as WebBrowser from 'expo-web-browser';
import { startOAuthSession } from '@/lib/oauthSession';
import { OAuthCancelledError } from '@/lib/oauthApple';

jest.mock('@/lib/oauthRedirect', () => {
  const actual = jest.requireActual('@/lib/oauthRedirect') as typeof import('@/lib/oauthRedirect');
  return {
    ...actual,
    oauthRedirectUri: () => 'biteback://auth/callback',
  };
});

describe('startOAuthSession', () => {
  beforeEach(() => {
    resetSupabaseMocks();
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockReset();
  });

  it('opens an auth session and returns the callback URL', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://example.supabase.co/auth/v1/authorize' },
      error: null,
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'biteback://auth/callback?code=pkce-code',
    });

    await expect(startOAuthSession('google')).resolves.toEqual({
      pendingRedirect: false,
      callbackUrl: 'biteback://auth/callback?code=pkce-code',
    });
    expect(mockSupabase.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: expect.objectContaining({
        redirectTo: 'biteback://auth/callback',
        skipBrowserRedirect: true,
      }),
    });
  });

  it('throws when the diner cancels the auth session', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://example.supabase.co/auth/v1/authorize' },
      error: null,
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'cancel' });
    await expect(startOAuthSession('google')).rejects.toBeInstanceOf(OAuthCancelledError);
  });

  it('throws when Supabase does not return an authorize URL', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: null },
      error: null,
    });
    await expect(startOAuthSession('google')).rejects.toThrow('did not return a URL');
  });

  it('throws when the provider call fails', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: null },
      error: { message: 'provider is not enabled' },
    });
    await expect(startOAuthSession('apple')).rejects.toThrow('provider is not enabled');
  });

  it('throws when the auth session is dismissed', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://example.supabase.co/auth/v1/authorize' },
      error: null,
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({ type: 'dismiss' });
    await expect(startOAuthSession('apple')).rejects.toBeInstanceOf(OAuthCancelledError);
  });

  it('throws when the callback URL has no session', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://example.supabase.co/auth/v1/authorize' },
      error: null,
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'biteback://scan',
    });
    await expect(startOAuthSession('google')).rejects.toThrow('did not return a session');
  });

  it('surfaces a provider error from the callback', async () => {
    mockSupabase.auth.signInWithOAuth.mockResolvedValue({
      data: { url: 'https://example.supabase.co/auth/v1/authorize' },
      error: null,
    });
    (WebBrowser.openAuthSessionAsync as jest.Mock).mockResolvedValue({
      type: 'success',
      url: 'biteback://auth/callback?error=server_error&error_description=nope',
    });
    await expect(startOAuthSession('apple')).rejects.toThrow('nope');
  });
});
