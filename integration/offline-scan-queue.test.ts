import { saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('offline scan queue idempotency', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns the same receipt when a client_request_id is saved twice', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const clientRequestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const firstId = await createDraftReceipt(diner.id, 'file:///queue.jpg');
    const first = await saveReceipt(firstId, diner.id, {
      restaurantName: 'Queue Grill',
      subtotal: 8,
      total: 8,
      totalCalories: 1600,
      locationCity: 'Austin',
      receiptDate: '2026-12-28',
      clientRequestId,
    });

    const retry = await saveReceipt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', diner.id, {
      restaurantName: 'Queue Grill Retry',
      subtotal: 9,
      total: 9,
      totalCalories: 900,
      locationCity: 'Austin',
      receiptDate: '2026-12-28',
      clientRequestId,
    });

    expect(retry.id).toBe(first.id);
    expect(retry.client_request_id).toBe(clientRequestId);
    expect(retry.restaurant_name).toBe('Queue Grill');
    expect(retry.receipt_date).toBe('2026-12-28');

    const { data: rows } = await diner.client
      .from('receipts')
      .select('id, receipt_date, client_request_id')
      .eq('client_request_id', clientRequestId);
    expect(rows).toHaveLength(1);
  });

  it('still applies RLS to receipts saved with a client_request_id', async () => {
    const ada = await createTestUser('Austin');
    const nia = await createTestUser('New York');
    created.push(ada, nia);
    await useApiAs(ada);

    const clientRequestId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const receiptId = await createDraftReceipt(ada.id, 'file:///queue-rls.jpg');
    const saved = await saveReceipt(receiptId, ada.id, {
      restaurantName: 'Private Queue',
      subtotal: 5,
      total: 5,
      totalCalories: 500,
      locationCity: 'Austin',
      clientRequestId,
    });

    const { data: stolen } = await nia.client
      .from('receipts')
      .select('id, client_request_id')
      .eq('id', saved.id);
    expect(stolen).toEqual([]);

    const { error: forged } = await nia.client.from('receipts').insert({
      user_id: ada.id,
      restaurant_name: 'Forged',
      subtotal: 1,
      total: 1,
      client_request_id: clientRequestId,
    });
    expect(forged).not.toBeNull();

    const niaDraft = await (async () => {
      await useApiAs(nia);
      return createDraftReceipt(nia.id, 'file:///nia.jpg');
    })();
    const niaSaved = await saveReceipt(niaDraft, nia.id, {
      restaurantName: 'Nia Queue',
      subtotal: 6,
      total: 6,
      totalCalories: 600,
      clientRequestId,
    });
    expect(niaSaved.id).not.toBe(saved.id);
    expect(niaSaved.user_id).toBe(nia.id);
  });
});
