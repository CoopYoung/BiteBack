import {
  enqueueScanSave,
  removeQueuedScan,
  listQueuedScans,
  setScanQueueStoreForTests,
  resetScanQueueForTests,
  type ScanQueueFileStore,
} from '@/lib/scanQueue';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function slowStore(): ScanQueueFileStore {
  const files = new Map<string, string>();
  return {
    async readQueue(userId) {
      await delay(5);
      const raw = files.get(userId);
      return raw ? JSON.parse(raw) : [];
    },
    async writeQueue(userId, entries) {
      await delay(5);
      files.set(userId, JSON.stringify(entries));
    },
    async copyImage(_userId, _clientRequestId, sourceUri) {
      return sourceUri;
    },
    async deleteImage() {
      await delay(5);
    },
  };
}

const base = {
  userId: 'user-a',
  draftReceiptId: null,
  restaurantName: 'Queue Grill',
  locationCity: 'Austin',
  subtotal: 1,
  tax: 0,
  total: 1,
  totalCalories: 1,
  receiptDate: null,
  imageHash: null,
  lineItems: [],
};

describe('scan queue concurrent writes', () => {
  beforeEach(() => {
    resetScanQueueForTests();
    setScanQueueStoreForTests(slowStore());
  });

  it('keeps a newly queued receipt when another entry is removed at the same time', async () => {
    await enqueueScanSave({ ...base, clientRequestId: 'a' });
    await Promise.all([
      removeQueuedScan('user-a', 'a'),
      enqueueScanSave({ ...base, clientRequestId: 'b' }),
    ]);
    expect((await listQueuedScans('user-a')).map((entry) => entry.clientRequestId)).toEqual(['b']);
  });

  it('keeps both receipts when two saves are queued at the same time', async () => {
    await Promise.all([
      enqueueScanSave({ ...base, clientRequestId: 'a' }),
      enqueueScanSave({ ...base, clientRequestId: 'b' }),
    ]);
    expect((await listQueuedScans('user-a')).map((entry) => entry.clientRequestId).sort()).toEqual([
      'a',
      'b',
    ]);
  });
});
