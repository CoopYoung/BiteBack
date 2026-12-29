import { queueReceiptSave, syncQueuedScans, setActiveScanQueueUser, fetchQueuedScans } from '@/lib/api/scanQueue';
import {
  resetScanQueueForTests,
  setScanQueueStoreForTests,
  type QueuedScanSave,
  type ScanQueueFileStore,
} from '@/lib/scanQueue';
import { createTestUser, removeUser, signOutApi, useApiAs, type TestUser } from './helpers';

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

describe('offline scan queue retry after a partial save', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    setActiveScanQueueUser(null);
    resetScanQueueForTests();
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('finishes line items instead of flagging its own receipt as a duplicate when there is no draft id', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);
    resetScanQueueForTests();
    setScanQueueStoreForTests(memoryStore());
    setActiveScanQueueUser(diner.id);

    const clientRequestId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await queueReceiptSave({
      clientRequestId,
      userId: diner.id,
      draftReceiptId: null,
      restaurantName: 'Partial Grill',
      locationCity: 'Austin',
      subtotal: 7,
      tax: 1,
      total: 8,
      totalCalories: 1600,
      receiptDate: '2026-12-28',
      lineItems: [{ item_name: 'Burger', price: 7, quantity: 1, calories: 1600 }],
    });

    // The receipt row landed, then the line-item write failed.
    const { error } = await diner.client.from('receipts').insert({
      id: clientRequestId,
      user_id: diner.id,
      restaurant_name: 'Partial Grill',
      location_city: 'Austin',
      subtotal: 7,
      tax: 1,
      total: 8,
      total_calories: 1600,
      receipt_date: '2026-12-28',
      client_request_id: clientRequestId,
    });
    expect(error).toBeNull();

    const result = await syncQueuedScans(diner.id);
    expect(result.pendingDuplicates).toHaveLength(0);
    expect(result.synced).toHaveLength(1);
    expect(await fetchQueuedScans(diner.id)).toHaveLength(0);

    const { data: rows } = await diner.client
      .from('receipts')
      .select('id')
      .eq('client_request_id', clientRequestId);
    expect(rows).toHaveLength(1);
    const { data: items } = await diner.client
      .from('line_items')
      .select('item_name')
      .eq('receipt_id', clientRequestId);
    expect(items).toEqual([{ item_name: 'Burger' }]);
  });
});
