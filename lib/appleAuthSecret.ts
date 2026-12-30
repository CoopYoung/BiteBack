/**
 * Apple Sign in with Apple client-secret helpers.
 * The Edge Function signs with the .p8 key. Unit tests cover the JWT shape.
 */

export interface AppleClientSecretInput {
  teamId: string;
  keyId: string;
  clientId: string;
  issuedAt: number;
  expiresAt: number;
}

export function appleClientSecretPayload(input: AppleClientSecretInput): Record<string, string | number> {
  return {
    iss: input.teamId,
    iat: input.issuedAt,
    exp: input.expiresAt,
    aud: 'https://appleid.apple.com',
    sub: input.clientId,
  };
}

export function appleSecretConfigured(env: {
  APPLE_TEAM_ID?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  APPLE_CLIENT_ID?: string;
}): boolean {
  return Boolean(
    env.APPLE_TEAM_ID?.trim() &&
      env.APPLE_KEY_ID?.trim() &&
      env.APPLE_PRIVATE_KEY?.trim() &&
      env.APPLE_CLIENT_ID?.trim(),
  );
}
