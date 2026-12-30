import * as AppleAuthentication from 'expo-apple-authentication';
import { createAppleNonce } from '@/lib/oauthNonce';
import { OAuthCancelledError, requestNativeAppleCredential } from '@/lib/oauthApple';

jest.mock('@/lib/oauthNonce', () => ({
  createAppleNonce: jest.fn(),
}));

describe('requestNativeAppleCredential', () => {
  beforeEach(() => {
    (createAppleNonce as jest.Mock).mockResolvedValue({
      rawNonce: 'raw-nonce',
      hashedNonce: 'hashed-nonce',
    });
    (AppleAuthentication.signInAsync as jest.Mock).mockReset();
  });

  it('passes the hashed nonce to Apple and returns the raw nonce', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
      identityToken: 'id-token',
      authorizationCode: 'auth-code',
      fullName: { givenName: 'Ada', familyName: 'Lovelace' },
    });

    await expect(requestNativeAppleCredential()).resolves.toEqual({
      identityToken: 'id-token',
      authorizationCode: 'auth-code',
      rawNonce: 'raw-nonce',
      fullName: 'Ada Lovelace',
    });
    expect(AppleAuthentication.signInAsync).toHaveBeenCalledWith(
      expect.objectContaining({ nonce: 'hashed-nonce' }),
    );
  });

  it('maps an Apple cancel to OAuthCancelledError', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockRejectedValue({ code: 'ERR_REQUEST_CANCELED' });
    await expect(requestNativeAppleCredential()).rejects.toBeInstanceOf(OAuthCancelledError);
  });

  it('throws when Apple returns no identity token', async () => {
    (AppleAuthentication.signInAsync as jest.Mock).mockResolvedValue({
      identityToken: null,
      authorizationCode: null,
      fullName: null,
    });
    await expect(requestNativeAppleCredential()).rejects.toThrow('identity token');
  });
});
