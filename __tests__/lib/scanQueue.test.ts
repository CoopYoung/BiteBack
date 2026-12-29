import { Platform } from 'react-native';
import {
  SCAN_QUEUE_AUTO_RETRY_LIMIT,
  enqueueScanSave,
  isQueueableSaveFailure,
  listQueuedScans,
  markQueuedScanFailure,
  removeQueuedScan,
  resetScanQueueForTests,
  nextScanQueueRetryAt,
  updateQueuedScan,
  scanQueueBackoffMs,
  setScanQueueStoreForTests,
  shouldAutoRetry,
  type QueuedScanSave,
  type ScanQueueFileStore,
} from '@/lib/scanQueue';
import { recordNetworkFailure, resetConnectivityForTests } from '@/lib/connectivity';
import { createClientRequestId } from '@/lib/uuid';

function memoryStore(): ScanQueueFileStore & { files: Map<string, string>; images: Map<string, string> } {
  const files = new Map<string, string>();
  const images = new Map<string, string>();
  return {
    files,
    images,
    async readQueue(userId) {
      const raw = files.get(userId);
      return raw ? (JSON.parse(raw) as QueuedScanSave[]) : [];
    },
    async writeQueue(userId, entries) {
      files.set(userId, JSON.stringify(entries));
    },
    async copyImage(userId, clientRequestId, sourceUri) {
      const dest = `file:///docs/scan-queue/${userId}/${clientRequestId}.jpg`;
      images.set(dest, sourceUri);
      return dest;
    },
    async deleteImage(userId, clientRequestId) {
      images.delete(`file:///docs/scan-queue/${userId}/${clientRequestId}.jpg`);
    },
  };
}

const payload = {
  clientRequestId: '11111111-1111-4111-8111-111111111111',
  userId: 'user-a',
  draftReceiptId: 'draft-1',
  restaurantName: 'Queue Grill',
  locationCity: 'Austin',
  subtotal: 7,
  tax: 1,
  total: 8,
  totalCalories: 1600,
  receiptDate: '2026-12-28',
  imageHash: 'abc123',
  imageUri: 'file:///tmp/receipt.jpg',
  lineItems: [{ item_name: 'Burger', price: 7, quantity: 1, calories: 1600 }],
};

describe('scan queue persistence', () => {
  beforeEach(() => {
    resetScanQueueForTests();
    resetConnectivityForTests();
    setScanQueueStoreForTests(memoryStore());
  });

  afterEach(() => {
    resetScanQueueForTests();
    resetConnectivityForTests();
  });

  it('stores a queued save with receipt_date, corrections, line items, and a copied photo', async () => {
    const store = memoryStore();
    setScanQueueStoreForTests(store);

    const saved = await enqueueScanSave(payload);
    expect(saved.receiptDate).toBe('2026-12-28');
    expect(saved.restaurantName).toBe('Queue Grill');
    expect(saved.lineItems).toEqual(payload.lineItems);
    expect(saved.imageUri).toBe(
      'file:///docs/scan-queue/user-a/11111111-1111-4111-8111-111111111111.jpg',
    );
    expect(store.images.size).toBe(1);

    const listed = await listQueuedScans('user-a');
    expect(listed).toHaveLength(1);
    expect(listed[0]?.tax).toBe(1);
    expect(listed[0]?.total).toBe(8);
  });

  it('keys the queue by user id and never returns another diner\'s items', async () => {
    await enqueueScanSave(payload);
    await enqueueScanSave({
      ...payload,
      clientRequestId: '22222222-2222-4222-8222-222222222222',
      userId: 'user-b',
      restaurantName: 'Other Grill',
    });

    expect(await listQueuedScans('user-a')).toHaveLength(1);
    expect((await listQueuedScans('user-a'))[0]?.restaurantName).toBe('Queue Grill');
    expect(await listQueuedScans('user-b')).toHaveLength(1);
    expect((await listQueuedScans('user-b'))[0]?.restaurantName).toBe('Other Grill');
  });

  it('deletes a queued item and its copied photo', async () => {
    const store = memoryStore();
    setScanQueueStoreForTests(store);
    await enqueueScanSave(payload);
    await removeQueuedScan('user-a', payload.clientRequestId);
    expect(await listQueuedScans('user-a')).toEqual([]);
    expect(store.images.size).toBe(0);
  });

  it('writes a JSON queue and copies the photo with expo-file-system on native', async () => {
    resetScanQueueForTests();
    const files = new Map<string, string>();
    jest.resetModules();
    jest.doMock('expo-file-system/legacy', () => ({
      documentDirectory: 'file:///docs/',
      makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
      getInfoAsync: jest.fn(async (path: string) => ({ exists: files.has(path) })),
      readAsStringAsync: jest.fn(async (path: string) => files.get(path) ?? ''),
      writeAsStringAsync: jest.fn(async (path: string, contents: string) => {
        files.set(path, contents);
      }),
      copyAsync: jest.fn(async ({ to }: { to: string }) => {
        files.set(to, 'image');
      }),
      moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
        const value = files.get(from);
        if (value != null) files.set(to, value);
        files.delete(from);
      }),
      deleteAsync: jest.fn(async (path: string) => {
        files.delete(path);
      }),
    }));
    const nativeQueue = require('@/lib/scanQueue') as typeof import('@/lib/scanQueue');
    nativeQueue.resetScanQueueForTests();
    await nativeQueue.enqueueScanSave(payload);
    expect(files.get('file:///docs/scan-queue/user-a/queue.json')).toContain('Queue Grill');
    expect(files.has('file:///docs/scan-queue/user-a/11111111-1111-4111-8111-111111111111.jpg')).toBe(
      true,
    );
    await nativeQueue.removeQueuedScan('user-a', payload.clientRequestId);
    expect(await nativeQueue.listQueuedScans('user-a')).toEqual([]);
  });

  it('renames a corrupt native queue file before treating it as empty', async () => {
    resetScanQueueForTests();
    const files = new Map<string, string>([
      ['file:///docs/scan-queue/user-a/queue.json', '{not-json'],
    ]);
    jest.resetModules();
    jest.doMock('expo-file-system/legacy', () => ({
      documentDirectory: 'file:///docs/',
      makeDirectoryAsync: jest.fn().mockResolvedValue(undefined),
      getInfoAsync: jest.fn(async (path: string) => ({ exists: files.has(path) })),
      readAsStringAsync: jest.fn(async (path: string) => files.get(path) ?? ''),
      writeAsStringAsync: jest.fn(async (path: string, contents: string) => {
        files.set(path, contents);
      }),
      copyAsync: jest.fn(),
      moveAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
        const value = files.get(from);
        if (value != null) files.set(to, value);
        files.delete(from);
      }),
      deleteAsync: jest.fn(async (path: string) => {
        files.delete(path);
      }),
    }));
    const nativeQueue = require('@/lib/scanQueue') as typeof import('@/lib/scanQueue');
    nativeQueue.resetScanQueueForTests();
    expect(await nativeQueue.listQueuedScans('user-a')).toEqual([]);
    expect(files.has('file:///docs/scan-queue/user-a/queue.json')).toBe(false);
    expect([...files.keys()].some((key) => key.endsWith('.corrupt'))).toBe(true);
    expect([...files.values()]).toContain('{not-json');
  });

  it('falls back to localStorage on web', async () => {
    resetScanQueueForTests();
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

    await enqueueScanSave({ ...payload, imageUri: null });
    expect(memory.get('biteback:scan-queue:user-a')).toContain('Queue Grill');
    expect(await listQueuedScans('user-a')).toHaveLength(1);

    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => original });
  });

  it('backs up corrupt web queue JSON before the next write', async () => {
    resetScanQueueForTests();
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
    const memory = new Map<string, string>([['biteback:scan-queue:user-a', '{bad']]);
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

    expect(await listQueuedScans('user-a')).toEqual([]);
    expect(memory.has('biteback:scan-queue:user-a')).toBe(false);
    expect([...memory.keys()].some((key) => key.includes('.corrupt'))).toBe(true);
    expect([...memory.values()]).toContain('{bad');

    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => original });
  });
});

describe('scan queue backoff', () => {
  beforeEach(() => {
    resetScanQueueForTests();
    setScanQueueStoreForTests(memoryStore());
  });

  afterEach(() => {
    resetScanQueueForTests();
  });

  it('doubles the delay after each failed attempt', () => {
    expect(scanQueueBackoffMs(0)).toBe(1000);
    expect(scanQueueBackoffMs(1)).toBe(2000);
    expect(scanQueueBackoffMs(2)).toBe(4000);
  });

  it('returns the earliest backoff and ignores entries waiting on a manual retry', async () => {
    await enqueueScanSave(payload);
    await updateQueuedScan('user-a', payload.clientRequestId, { nextAttemptAt: 5000 });
    const queued = await listQueuedScans('user-a');
    expect(queued[0]?.nextAttemptAt).toBe(5000);
    expect(nextScanQueueRetryAt(queued, 1000)).toBe(5000);
    await updateQueuedScan('user-a', payload.clientRequestId, { needsManualRetry: true });
    expect(nextScanQueueRetryAt(await listQueuedScans('user-a'), 1000)).toBeNull();
  });

  it('requires a manual retry after a few automatic failures', async () => {
    await enqueueScanSave(payload);
    await markQueuedScanFailure('user-a', payload.clientRequestId, new Error('Failed to fetch'), 1_000);
    await markQueuedScanFailure('user-a', payload.clientRequestId, new Error('Failed to fetch'), 4_000);
    const afterThird = await markQueuedScanFailure(
      'user-a',
      payload.clientRequestId,
      new Error('Failed to fetch'),
      10_000,
    );
    expect(afterThird?.attemptCount).toBe(SCAN_QUEUE_AUTO_RETRY_LIMIT);
    expect(afterThird?.needsManualRetry).toBe(true);
    expect(shouldAutoRetry(afterThird as QueuedScanSave, 20_000)).toBe(false);
  });

  it('treats offline and wrapped network errors as queueable save failures', () => {
    expect(isQueueableSaveFailure(new Error('Failed to save receipt: Failed to fetch'))).toBe(true);
    recordNetworkFailure(new TypeError('Failed to fetch'));
    recordNetworkFailure(new TypeError('Failed to fetch'));
    expect(isQueueableSaveFailure()).toBe(true);
  });
});

describe('client request ids', () => {
  it('creates a UUID for idempotent saves', () => {
    const id = createClientRequestId();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });
});
