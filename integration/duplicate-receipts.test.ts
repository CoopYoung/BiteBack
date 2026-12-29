import { findPossibleDuplicateReceipts, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

async function saveScoredReceipt(
  user: TestUser,
  params: {
    restaurantName: string;
    city: string;
    total: number;
    imageHash?: string;
    createdAt?: string;
    receiptDate?: string | null;
  },
): Promise<string> {
  const receiptId = await createDraftReceipt(user.id, 'file:///dup.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: params.restaurantName,
    subtotal: params.total,
    total: params.total,
    totalCalories: 800,
    locationCity: params.city,
    imageHash: params.imageHash,
    receiptDate: params.receiptDate,
  });
  if (params.createdAt) {
    const { error } = await service
      .from('receipts')
      .update({ created_at: params.createdAt })
      .eq('id', receiptId);
    if (error) throw new Error(error.message);
  }
  return receiptId;
}

describe('find_possible_duplicate_receipts', () => {
  const created: TestUser[] = [];
  const originalTz = process.env.TZ;

  beforeAll(() => {
    process.env.TZ = 'UTC';
  });

  afterEach(async () => {
    process.env.TZ = 'UTC';
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('matches the same restaurant, city, total, and local day', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const stamp = Date.now().toString(36);
    const restaurant = `Dup Grill ${stamp}`;
    const savedId = await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Austin',
      total: 12.5,
      createdAt: '2026-12-29T15:00:00.000Z',
    });

    const matches = await findPossibleDuplicateReceipts({
      restaurantName: `  ${restaurant.toUpperCase()}  `,
      city: 'austin',
      total: 12.5,
      createdAt: '2026-12-29T23:59:59.000Z',
      excludeReceiptId: null,
    });

    expect(matches.map((row) => row.id)).toEqual([savedId]);
    expect(matches[0]?.matched_rule).toBe('details');
    expect(matches[0]?.restaurant_name).toBe(restaurant);
    expect(Number(matches[0]?.total)).toBe(12.5);
  });

  it('matches the same photo hash even on another day', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const hash = `photo${Date.now().toString(36)}`;
    const savedId = await saveScoredReceipt(diner, {
      restaurantName: `Photo Grill ${Date.now().toString(36)}`,
      city: 'Austin',
      total: 9,
      imageHash: hash,
      createdAt: '2026-12-20T12:00:00.000Z',
    });

    const matches = await findPossibleDuplicateReceipts({
      restaurantName: 'Different Place',
      city: 'Dallas',
      total: 4,
      createdAt: '2026-12-29T12:00:00.000Z',
      imageHash: hash.toUpperCase(),
    });

    expect(matches.map((row) => row.id)).toEqual([savedId]);
    expect(matches[0]?.matched_rule).toBe('photo');
  });

  it('does not match another diner, a draft, or the next local day', async () => {
    const diner = await createTestUser('Austin');
    const other = await createTestUser('Austin');
    created.push(diner, other);

    const stamp = Date.now().toString(36);
    const restaurant = `Boundary Grill ${stamp}`;
    const hash = `hash${stamp}`;

    await useApiAs(other);
    await saveScoredReceipt(other, {
      restaurantName: restaurant,
      city: 'Austin',
      total: 11,
      imageHash: hash,
      createdAt: '2026-12-29T18:00:00.000Z',
    });

    await useApiAs(diner);
    const draftId = await createDraftReceipt(diner.id, 'file:///draft.jpg');
    await diner.client.from('receipts').update({ image_hash: hash }).eq('id', draftId);

    await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Austin',
      total: 11,
      imageHash: hash,
      createdAt: '2026-12-30T00:00:00.000Z',
    });

    const sameDay = await findPossibleDuplicateReceipts({
      restaurantName: restaurant,
      city: 'Austin',
      total: 11,
      createdAt: '2026-12-29T22:00:00.000Z',
    });
    expect(sameDay).toEqual([]);

    const otherDinerPhoto = await findPossibleDuplicateReceipts({
      restaurantName: 'Unrelated',
      city: 'Austin',
      total: 2,
      createdAt: '2026-12-29T22:00:00.000Z',
      imageHash: hash,
    });
    expect(otherDinerPhoto.map((row) => row.id)).not.toContain(draftId);
    expect(otherDinerPhoto.every((row) => row.matched_rule === 'photo')).toBe(true);
    expect(otherDinerPhoto).toHaveLength(1);

    const nextDayPhoto = await findPossibleDuplicateReceipts({
      restaurantName: 'Other Spot',
      city: 'Austin',
      total: 3,
      createdAt: '2026-12-30T01:00:00.000Z',
      imageHash: hash,
    });
    expect(nextDayPhoto).toHaveLength(1);
    expect(nextDayPhoto[0]?.matched_rule).toBe('photo');
    expect(nextDayPhoto[0]?.id).not.toBe(draftId);
  });

  it('does not match the receipt currently being saved', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const savedId = await saveScoredReceipt(diner, {
      restaurantName: `Self Grill ${Date.now().toString(36)}`,
      city: 'Austin',
      total: 7,
      createdAt: '2026-12-29T10:00:00.000Z',
    });
    const receipt = await diner.client.from('receipts').select('restaurant_name').eq('id', savedId).single();

    const matches = await findPossibleDuplicateReceipts({
      restaurantName: receipt.data?.restaurant_name ?? '',
      city: 'Austin',
      total: 7,
      createdAt: '2026-12-29T10:00:00.000Z',
      excludeReceiptId: savedId,
    });
    expect(matches).toEqual([]);
  });

  it('stores receipt_date and leaves created_at unchanged', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const receiptId = await createDraftReceipt(diner.id, 'file:///date.jpg');
    const before = await diner.client.from('receipts').select('created_at').eq('id', receiptId).single();
    expect(before.error).toBeNull();

    await saveReceipt(receiptId, diner.id, {
      restaurantName: `Date Grill ${Date.now().toString(36)}`,
      subtotal: 8,
      total: 8,
      totalCalories: 800,
      locationCity: 'Austin',
      receiptDate: '2026-12-20',
    });

    const after = await diner.client
      .from('receipts')
      .select('created_at, receipt_date')
      .eq('id', receiptId)
      .single();
    expect(after.error).toBeNull();
    expect(after.data?.receipt_date).toBe('2026-12-20');
    expect(after.data?.created_at).toBe(before.data?.created_at);
  });

  it('matches the reviewed receipt_date even when created_at is another UTC day', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const restaurant = `Reviewed Grill ${Date.now().toString(36)}`;
    const savedId = await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Austin',
      total: 14,
      receiptDate: '2026-12-20',
      createdAt: '2026-12-29T15:00:00.000Z',
    });

    const byReviewedDay = await findPossibleDuplicateReceipts({
      restaurantName: restaurant,
      city: 'Austin',
      total: 14,
      createdAt: '2026-12-29T18:00:00.000Z',
      receiptDate: '2026-12-20',
    });
    expect(byReviewedDay.map((row) => row.id)).toEqual([savedId]);

    const byScanDay = await findPossibleDuplicateReceipts({
      restaurantName: restaurant,
      city: 'Austin',
      total: 14,
      createdAt: '2026-12-29T18:00:00.000Z',
    });
    expect(byScanDay).toEqual([]);
  });

  it('matches 5:30 PM and 6:30 PM Chicago receipts on the same local day', async () => {
    const diner = await createTestUser('Chicago');
    created.push(diner);
    const { error: zoneError } = await diner.client
      .from('users')
      .update({ time_zone: 'America/Chicago' })
      .eq('id', diner.id);
    expect(zoneError).toBeNull();
    await useApiAs(diner);

    const restaurant = `Chicago Grill ${Date.now().toString(36)}`;
    // 5:30 PM and 6:30 PM America/Chicago on 2026-12-29.
    const savedId = await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Chicago',
      total: 16,
      createdAt: '2026-12-29T23:30:00.000Z',
    });

    // CI runs in UTC, so pass the Chicago local day the device would send.
    const { data, error } = await diner.client.rpc('find_possible_duplicate_receipts', {
      p_restaurant: restaurant,
      p_city: 'Chicago',
      p_total: 16,
      p_day: '2026-12-29',
      p_image_hash: null,
      p_exclude_id: null,
    });
    expect(error).toBeNull();
    expect((data ?? []).map((row: { id: string }) => row.id)).toEqual([savedId]);
    expect((data ?? [])[0]?.matched_rule).toBe('details');
  });
});
