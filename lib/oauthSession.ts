import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from '@/lib/supabase';
import {
  expoGoRedirectMessage,
  isExpoGoRedirect,
  oauthRedirectUri,
  parseAuthCallbackUrl,
} from '@/lib/oauthRedirect';
import { OAuthCancelledError } from '@/lib/oauthApple';

WebBrowser.maybeCompleteAuthSession();

export type OAuthProvider = 'google' | 'apple';

export interface OAuthSessionResult {
  pendingRedirect: boolean;
  callbackUrl?: string;
}

function providerLabel(provider: OAuthProvider): string {
  return provider === 'apple' ? 'Apple' : 'Google';
}

/**
 * Start a Supabase OAuth PKCE flow.
 * Native uses an auth session and the app redirect. Web uses the page origin.
 */
export async function startOAuthSession(provider: OAuthProvider): Promise<OAuthSessionResult> {
  const redirectTo = oauthRedirectUri();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      skipBrowserRedirect: Platform.OS !== 'web',
      queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined,
    },
  });
  if (error) {
    throw new Error(error.message || `${providerLabel(provider)} sign-in failed.`);
  }
  if (Platform.OS === 'web') {
    return { pendingRedirect: true };
  }
  if (!data.url) {
    throw new Error(`${providerLabel(provider)} sign-in did not return a URL.`);
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw new OAuthCancelledError();
  }
  if (result.type !== 'success' || !result.url) {
    if (isExpoGoRedirect(redirectTo)) {
      throw new Error(expoGoRedirectMessage(redirectTo));
    }
    throw new Error(`${providerLabel(provider)} sign-in failed.`);
  }

  const parsed = parseAuthCallbackUrl(result.url);
  if (!parsed || parsed.kind === 'ignored') {
    if (isExpoGoRedirect(redirectTo)) {
      throw new Error(expoGoRedirectMessage(redirectTo));
    }
    throw new Error(`${providerLabel(provider)} sign-in did not return a session.`);
  }
  if (parsed.kind === 'cancel') {
    throw new OAuthCancelledError();
  }
  if (parsed.kind === 'error') {
    throw new Error(parsed.message || `${providerLabel(provider)} sign-in failed.`);
  }
  return { pendingRedirect: false, callbackUrl: result.url };
}
