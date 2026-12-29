import { createClientRequestId, isUuid } from '@/lib/uuid';

describe('uuid helpers', () => {
  it('accepts a generated request id', () => {
    const id = createClientRequestId();
    expect(isUuid(id)).toBe(true);
  });

  it('falls back when randomUUID is missing', () => {
    const original = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {
        getRandomValues: (bytes: Uint8Array) => {
          bytes.fill(7);
          return bytes;
        },
      },
    });
    const id = createClientRequestId();
    expect(isUuid(id)).toBe(true);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: original });
  });

  it('rejects a non-uuid receipt id', () => {
    expect(isUuid('demo-draft-1')).toBe(false);
  });
});
