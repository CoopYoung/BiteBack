import {
  deleteQueuedScan,
  dismissQueuedDuplicate,
  fetchPendingHistoryReceipts,
  fetchQueuedScanCount,
  fetchQueuedScans,
  queueReceiptSave,
  retryQueuedScan,
  setActiveScanQueueUser,
  syncQueuedScans,
} from '@/lib/api/scanQueue';
import {
  findPossibleDuplicateReceipts,
  findReceiptByClientRequestId,
  replaceReceiptLineItems,
  retryReceiptPhoto,
  saveReceipt,
} from '@/lib/api/receipts';
import {
  enqueueScanSave,
  resetScanQueueForTests,
  setScanQueueStoreForTests,
  type QueuedScanSave,
  type ScanQueueFileStore,
} from '@/lib/scanQueue';
import { resetConnectivityForTests } from '@/lib/connectivity';

jest.mock('@/lib/api/receipts', () => ({
  findPossibleDuplicateReceipts: jest.fn(),
  findReceiptByClientRequestId: jest.fn(),
  replaceReceiptLineItems: jest.fn(),
  retryReceiptPhoto: jest.fn(),
  saveReceipt: jest.fn(),
}));

function memoryStore(): ScanQueueFileStore {
  const files = new Map<string, string>();
  return {
    async readQueue(userId) {
      const raw = files.get(userId);
      return raw ? (JSON.parse(raw) as QueuedScanSave[]) : [];
    },
    async writeQueue(userId, entries) {
      files.set(userId, JSON.stringify(entries));
    },
    async copyImage(_userId, _clientRequestId, sourceUri) {
      return sourceUri;
    },
    async deleteImage() {},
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

describe('scan queue sync API', () => {
  beforeEach(() => {
    resetScanQueueForTests();
    resetConnectivityForTests();
    setScanQueueStoreForTests(memoryStore());
    setActiveScanQueueUser('user-a');
    (findPossibleDuplicateReceipts as jest.Mock).mockReset().mockResolvedValue([]);
    (findReceiptByClientRequestId as jest.Mock).mockReset().mockResolvedValue(null);
    (saveReceipt as jest.Mock).mockReset().mockResolvedValue({
      id: 'saved-1',
      user_id: 'user-a',
      restaurant_name: 'Queue Grill',
      receipt_date: '2026-12-28',
      client_request_id: payload.clientRequestId,
    });
    (replaceReceiptLineItems as jest.Mock).mockReset().mockResolvedValue([]);
    (retryReceiptPhoto as jest.Mock).mockReset().mockResolvedValue('user-a/saved-1/original.jpg');
  });

  afterEach(() => {
    setActiveScanQueueUser(null);
    resetScanQueueForTests();
    resetConnectivityForTests();
    (saveReceipt as jest.Mock).mockReset();
  });

  it('queues a save and lists it only for that user', async () => {
    await queueReceiptSave(payload);
    await queueReceiptSave({
      ...payload,
      clientRequestId: '22222222-2222-4222-8222-222222222222',
      userId: 'user-b',
      restaurantName: 'Other Grill',
    });

    expect(await fetchQueuedScanCount('user-a')).toBe(1);
    expect((await fetchQueuedScans('user-a'))[0]?.receiptDate).toBe('2026-12-28');
    expect((await fetchPendingHistoryReceipts('user-a'))[0]?.pending_sync).toBe(true);
    expect(await fetchQueuedScanCount('user-b')).toBe(1);
  });

  it('syncs a queued receipt, including line items, date, and photo', async () => {
    await enqueueScanSave(payload);
    const result = await syncQueuedScans('user-a');
    expect(result.synced).toHaveLength(1);
    expect(saveReceipt).toHaveBeenCalledWith(
      'draft-1',
      'user-a',
      expect.objectContaining({
        restaurantName: 'Queue Grill',
        receiptDate: '2026-12-28',
        clientRequestId: payload.clientRequestId,
        tax: 1,
      }),
    );
    expect(replaceReceiptLineItems).toHaveBeenCalledWith('saved-1', payload.lineItems);
    expect(retryReceiptPhoto).toHaveBeenCalled();
    expect(await fetchQueuedScanCount('user-a')).toBe(0);
  });

  it('does not sync another user\'s queue after the active user changes', async () => {
    await enqueueScanSave(payload);
    setActiveScanQueueUser('user-b');
    const result = await syncQueuedScans('user-a');
    expect(result.synced).toEqual([]);
    expect(saveReceipt).not.toHaveBeenCalled();
    expect(await fetchQueuedScanCount('user-a')).toBe(1);
  });

  it('holds a duplicate for the same warning the normal save flow uses', async () => {
    (findPossibleDuplicateReceipts as jest.Mock).mockResolvedValue([
      {
        id: 'older-1',
        created_at: '2026-12-28T18:00:00.000Z',
        total: 8,
        restaurant_name: 'Queue Grill',
        matched_rule: 'details',
      },
    ]);
    await enqueueScanSave(payload);
    const result = await syncQueuedScans('user-a');
    expect(result.pendingDuplicates).toHaveLength(1);
    expect(saveReceipt).not.toHaveBeenCalled();
    expect((await fetchQueuedScans('user-a'))[0]?.duplicateMatches).toHaveLength(1);

    await retryQueuedScan('user-a', payload.clientRequestId, { saveAnyway: true });
    expect(saveReceipt).toHaveBeenCalled();
  });

  it('keeps a failed save queued and requires a manual retry after repeated failures', async () => {
    (saveReceipt as jest.Mock).mockRejectedValue(new Error('Failed to save receipt: Failed to fetch'));
    await enqueueScanSave(payload);
    await syncQueuedScans('user-a', { manual: true, clientRequestId: payload.clientRequestId });
    await syncQueuedScans('user-a', { manual: true, clientRequestId: payload.clientRequestId });
    await syncQueuedScans('user-a', { manual: true, clientRequestId: payload.clientRequestId });
    const queued = (await fetchQueuedScans('user-a'))[0];
    expect(queued?.needsManualRetry).toBe(true);

    (saveReceipt as jest.Mock).mockResolvedValue({ id: 'saved-1', user_id: 'user-a' });
    await retryQueuedScan('user-a', payload.clientRequestId);
    expect(await fetchQueuedScanCount('user-a')).toBe(0);
  });

  it('does not flag a partial save as its own duplicate', async () => {
    (findReceiptByClientRequestId as jest.Mock).mockResolvedValue({
      id: payload.clientRequestId,
      user_id: 'user-a',
    });
    (findPossibleDuplicateReceipts as jest.Mock).mockImplementation(async (query: { excludeReceiptId?: string }) => {
      if (query.excludeReceiptId === payload.clientRequestId) return [];
      return [
        {
          id: payload.clientRequestId,
          created_at: '2026-12-28T18:00:00.000Z',
          total: 8,
          restaurant_name: 'Queue Grill',
          matched_rule: 'details',
        },
      ];
    });
    await enqueueScanSave({ ...payload, draftReceiptId: null });
    const result = await syncQueuedScans('user-a');
    expect(result.pendingDuplicates).toHaveLength(0);
    expect(result.synced).toHaveLength(1);
    expect(replaceReceiptLineItems).toHaveBeenCalled();
  });

  it('keeps the queued receipt and photo when the photo upload fails', async () => {
    (retryReceiptPhoto as jest.Mock).mockRejectedValue(new Error('upload failed'));
    await enqueueScanSave(payload);
    const result = await syncQueuedScans('user-a');
    expect(result.synced).toHaveLength(0);
    const queued = await fetchQueuedScans('user-a');
    expect(queued).toHaveLength(1);
    expect(queued[0]?.imageUri).toBe(payload.imageUri);
    expect(queued[0]?.attemptCount).toBe(1);
  });

  it('aborts an in-flight sync when the active user signs out', async () => {
    let release: (() => void) | undefined;
    let started: (() => void) | undefined;
    const saveStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    (saveReceipt as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          started?.();
          release = () =>
            resolve({
              id: 'saved-1',
              user_id: 'user-a',
            });
        }),
    );
    await enqueueScanSave(payload);
    await enqueueScanSave({
      ...payload,
      clientRequestId: '22222222-2222-4222-8222-222222222222',
      restaurantName: 'Second Grill',
    });
    const syncing = syncQueuedScans('user-a');
    await saveStarted;
    setActiveScanQueueUser(null);
    release?.();
    const result = await syncing;
    expect(result.synced.length).toBeLessThan(2);
    expect(await fetchQueuedScanCount('user-a')).toBeGreaterThan(0);
  });

  it('runs one follow-up sync when Retry is pressed during an in-flight sync', async () => {
    let release: (() => void) | undefined;
    let started: (() => void) | undefined;
    const saveStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    (saveReceipt as jest.Mock).mockImplementation(
      () =>
        new Promise((resolve) => {
          started?.();
          release = () =>
            resolve({
              id: 'saved-1',
              user_id: 'user-a',
            });
        }),
    );
    await enqueueScanSave(payload);
    await enqueueScanSave({
      ...payload,
      clientRequestId: '22222222-2222-4222-8222-222222222222',
      restaurantName: 'Second Grill',
    });
    const { updateQueuedScan } = require('@/lib/scanQueue') as typeof import('@/lib/scanQueue');
    await updateQueuedScan('user-a', '22222222-2222-4222-8222-222222222222', {
      nextAttemptAt: Date.now() + 60_000,
    });
    const first = syncQueuedScans('user-a');
    await saveStarted;
    const retry = retryQueuedScan('user-a', '22222222-2222-4222-8222-222222222222');
    (saveReceipt as jest.Mock).mockResolvedValue({ id: 'saved-1', user_id: 'user-a' });
    release?.();
    await first;
    const follow = await retry;
    expect(follow.synced.length).toBeGreaterThan(0);
    expect(await fetchQueuedScanCount('user-a')).toBe(0);
  });

  it('reports the earliest backoff time and no timer when every entry needs a manual retry', async () => {
    await enqueueScanSave(payload);
    await enqueueScanSave({
      ...payload,
      clientRequestId: '22222222-2222-4222-8222-222222222222',
    });
    const { updateQueuedScan } = require('@/lib/scanQueue') as typeof import('@/lib/scanQueue');
    await updateQueuedScan('user-a', payload.clientRequestId, {
      nextAttemptAt: Date.now() + 4000,
    });
    await updateQueuedScan('user-a', '22222222-2222-4222-8222-222222222222', {
      needsManualRetry: true,
    });
    const waiting = await syncQueuedScans('user-a');
    expect(waiting.synced).toHaveLength(0);
    expect(waiting.nextRetryAt).toBeGreaterThan(Date.now());

    await updateQueuedScan('user-a', payload.clientRequestId, { needsManualRetry: true });
    const manualOnly = await syncQueuedScans('user-a');
    expect(manualOnly.nextRetryAt).toBeNull();
  });

  it('deletes a queued item and can dismiss a duplicate warning', async () => {
    await enqueueScanSave(payload);
    await dismissQueuedDuplicate('user-a', payload.clientRequestId);
    expect((await fetchQueuedScans('user-a'))[0]?.needsManualRetry).toBe(true);
    await deleteQueuedScan('user-a', payload.clientRequestId);
    expect(await fetchQueuedScanCount('user-a')).toBe(0);
  });
});
