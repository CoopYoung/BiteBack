import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { createAppleNonce } from '@/lib/oauthNonce';

export interface AppleNativeCredential {
  identityToken: string;
  authorizationCode: string | null;
  rawNonce: string;
  fullName: string | null;
}

export class OAuthCancelledError extends Error {
  constructor() {
    super('Sign-in was cancelled.');
    this.name = 'OAuthCancelledError';
  }
}

function appleFullName(
  fullName: AppleAuthentication.AppleAuthenticationFullName | null,
): string | null {
  if (!fullName) return null;
  const parts = [fullName.givenName, fullName.middleName, fullName.familyName]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : null;
}

export async function isNativeAppleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function requestNativeAppleCredential(): Promise<AppleNativeCredential> {
  const { rawNonce, hashedNonce } = await createAppleNonce();
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });
    if (!credential.identityToken) {
      throw new Error('Apple did not return an identity token.');
    }
    return {
      identityToken: credential.identityToken,
      authorizationCode: credential.authorizationCode,
      rawNonce,
      fullName: appleFullName(credential.fullName),
    };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    if (code === 'ERR_REQUEST_CANCELED' || code === 'ERR_CANCELED') {
      throw new OAuthCancelledError();
    }
    throw error instanceof Error ? error : new Error('Apple sign-in failed.');
  }
}
