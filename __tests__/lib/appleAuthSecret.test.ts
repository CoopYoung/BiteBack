import { appleClientSecretPayload, appleSecretConfigured } from '@/lib/appleAuthSecret';

describe('apple auth secret helpers', () => {
  it('builds the Apple client secret claims', () => {
    expect(
      appleClientSecretPayload({
        teamId: 'TEAM',
        keyId: 'KEY',
        clientId: 'com.example.biteback',
        issuedAt: 10,
        expiresAt: 20,
      }),
    ).toEqual({
      iss: 'TEAM',
      iat: 10,
      exp: 20,
      aud: 'https://appleid.apple.com',
      sub: 'com.example.biteback',
    });
  });

  it('requires every Apple secret', () => {
    expect(appleSecretConfigured({})).toBe(false);
    expect(
      appleSecretConfigured({
        APPLE_TEAM_ID: 'TEAM',
        APPLE_KEY_ID: 'KEY',
        APPLE_PRIVATE_KEY: '-----BEGIN',
        APPLE_CLIENT_ID: 'com.example.biteback',
      }),
    ).toBe(true);
  });
});
