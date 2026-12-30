import { createAppleNonce, createRawNonce, sha256Hex } from '@/lib/oauthNonce';

describe('oauth nonce', () => {
  it('creates a 64-character hex raw nonce', () => {
    const nonce = createRawNonce();
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(createRawNonce()).not.toBe(nonce);
  });

  it('hashes the raw nonce with SHA-256 hex', async () => {
    await expect(sha256Hex('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('returns a hashed nonce that is not the raw value', async () => {
    const { rawNonce, hashedNonce } = await createAppleNonce();
    expect(hashedNonce).toBe(await sha256Hex(rawNonce));
    expect(hashedNonce).not.toBe(rawNonce);
    expect(hashedNonce).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses the software SHA-256 when Web Crypto is missing', async () => {
    const original = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    try {
      await expect(sha256Hex('abc')).resolves.toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
      expect(createRawNonce()).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { configurable: true, value: original });
    }
  });
});
