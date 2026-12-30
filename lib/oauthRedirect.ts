import { Platform } from 'react-native';
import * as Linking from 'expo-linking';

export type AuthCallbackKind = 'code' | 'tokens' | 'error' | 'cancel' | 'recovery' | 'ignored';

export interface AuthCallbackResult {
  kind: AuthCallbackKind;
  code?: string;
  accessToken?: string;
  refreshToken?: string;
  message?: string;
  isRecovery?: boolean;
}

const AUTH_CALLBACK_PATH = 'auth/callback';

function parseUrl(href: string): URL | null {
  try {
    return new URL(href);
  } catch {
    try {
      return new URL(href, 'https://biteback.local');
    } catch {
      return null;
    }
  }
}

function paramsFromUrl(url: URL): URLSearchParams {
  const query = new URLSearchParams(url.search.startsWith('?') ? url.search.slice(1) : url.search);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  hash.forEach((value, key) => {
    if (!query.has(key)) query.set(key, value);
  });
  return query;
}

/** Redirect that Supabase Auth sends the diner back to after Google or Apple OAuth. */
export function oauthRedirectUri(): string {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin;
    }
  }
  return Linking.createURL(AUTH_CALLBACK_PATH);
}

export function isExpoGoRedirect(uri: string): boolean {
  return uri.startsWith('exp://') || uri.startsWith('exps://');
}

/**
 * PKCE codes are only exchanged from our OAuth callback or a web/reset
 * redirect. A random deep link with `?code=` must not create a session.
 */
export function isOwnAuthRedirect(href: string | undefined): boolean {
  if (!href) return false;
  if (href.startsWith('http://') || href.startsWith('https://')) return true;
  return href.includes('auth/callback');
}

export function expoGoRedirectMessage(uri: string): string {
  return (
    `This Expo Go session returns to ${uri}. Add that URL, or exp://**, ` +
    'to the Supabase Auth redirect list, then try again.'
  );
}

/**
 * Parse a Supabase OAuth or recovery callback.
 * Query and hash are both read so PKCE (`?code=`) and implicit tokens work.
 */
export function parseAuthCallbackUrl(href: string | undefined): AuthCallbackResult | null {
  if (!href) return null;
  const url = parseUrl(href);
  if (!url) return null;
  const params = paramsFromUrl(url);
  const error = params.get('error') ?? params.get('error_code');
  const errorDescription = params.get('error_description') ?? params.get('error_code');
  if (error === 'access_denied' && (params.get('error_code') === 'user_cancelled' || !params.get('code'))) {
    return { kind: 'cancel', message: 'Sign-in was cancelled.' };
  }
  if (error) {
    return {
      kind: 'error',
      message: friendlyOAuthError(error, errorDescription),
    };
  }

  const type = params.get('type');
  const code = params.get('code');
  if (code) {
    return { kind: type === 'recovery' ? 'recovery' : 'code', code, isRecovery: type === 'recovery' };
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (accessToken && refreshToken) {
    if (type === 'recovery') {
      return {
        kind: 'recovery',
        accessToken,
        refreshToken,
        isRecovery: true,
      };
    }
    return { kind: 'tokens', accessToken, refreshToken };
  }

  return { kind: 'ignored' };
}

export function friendlyOAuthError(error: string, description?: string | null): string {
  const code = error.toLowerCase();
  const detail = (description ?? '').toLowerCase();
  if (code === 'email_exists' || detail.includes('already belongs to an existing account')) {
    return 'That email already has an account. Sign in with the original method, then link this provider.';
  }
  if (code.includes('provider') && (detail.includes('not enabled') || detail.includes('unsupported'))) {
    return 'That sign-in provider is not configured yet.';
  }
  if (detail.includes('redirect')) {
    return 'This sign-in redirect is not allowed. Add the app URL in Supabase Auth settings.';
  }
  if (description && description.trim()) return description.trim();
  return 'Sign-in failed. Try again.';
}

export function isAuthCallbackUrl(href: string | undefined): boolean {
  const parsed = parseAuthCallbackUrl(href);
  return parsed != null && parsed.kind !== 'ignored';
}
