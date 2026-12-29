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

  it('deletes a queued item and can dismiss a duplicate warning', async () => {
    await enqueueScanSave(payload);
    await dismissQueuedDuplicate('user-a', payload.clientRequestId);
    expect((await fetchQueuedScans('user-a'))[0]?.needsManualRetry).toBe(true);
    await deleteQueuedScan('user-a', payload.clientRequestId);
    expect(await fetchQueuedScanCount('user-a')).toBe(0);
  });
});
