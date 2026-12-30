import { createDraftReceipt } from '@/lib/services/receipt';
import { createTestUser, removeUser, useApiAs, type TestUser } from './helpers';

describe('UGC content filter', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('rejects an objectionable post caption and still accepts ordinary text', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const blocked = await diner.client.from('posts').insert({
      user_id: diner.id,
      caption: 'kill yourself',
    });
    expect(blocked.error?.message ?? '').toMatch(/not allowed/i);

    const allowed = await diner.client
      .from('posts')
      .insert({
        user_id: diner.id,
        caption: 'Worth the wait',
      })
      .select('id, caption')
      .single();
    expect(allowed.error).toBeNull();
    expect(allowed.data?.caption).toBe('Worth the wait');

    const innocent = await diner.client.from('posts').insert({
      user_id: diner.id,
      caption: 'skill yourself with this recipe',
    });
    expect(innocent.error).toBeNull();
  });

  it('rejects objectionable restaurant names and custom tags, and allows skill yourself', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const receiptId = await createDraftReceipt(diner.id);
    const blockedName = await diner.client
      .from('receipts')
      .update({ restaurant_name: 'kill yourself' })
      .eq('id', receiptId);
    expect(blockedName.error?.message ?? '').toMatch(/not allowed/i);

    const allowedName = await diner.client
      .from('receipts')
      .update({ restaurant_name: 'skill yourself kitchen' })
      .eq('id', receiptId);
    expect(allowedName.error).toBeNull();

    const { data: line, error: lineError } = await diner.client
      .from('line_items')
      .insert({
        receipt_id: receiptId,
        item_name: 'Taco',
        price: 4,
      })
      .select('id')
      .single();
    expect(lineError).toBeNull();

    const blockedTag = await diner.client.from('item_tags').insert({
      line_item_id: line?.id,
      tag: 'kill yourself',
      up_votes: 0,
      down_votes: 0,
    });
    expect(blockedTag.error?.message ?? '').toMatch(/not allowed/i);

    const allowedTag = await diner.client.from('item_tags').insert({
      line_item_id: line?.id,
      tag: 'crispy',
      up_votes: 0,
      down_votes: 0,
    });
    expect(allowedTag.error).toBeNull();
  });
});
