import { fetchScannedRestaurantNames, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

describe('scanned restaurant names', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('returns distinct names from scored receipts and skips drafts', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);

    const draftId = await createDraftReceipt(diner.id, 'file:///draft.jpg');
    expect(draftId).toBeTruthy();

    const first = await createDraftReceipt(diner.id, 'file:///one.jpg');
    await saveReceipt(first, diner.id, {
      restaurantName: 'Taco Stand',
      subtotal: 8,
      total: 10,
      totalCalories: 800,
      locationCity: 'Austin',
    });
    const second = await createDraftReceipt(diner.id, 'file:///two.jpg');
    await saveReceipt(second, diner.id, {
      restaurantName: 'Taco Stand',
      subtotal: 8,
      total: 10,
      totalCalories: 900,
      locationCity: 'Austin',
    });
    const third = await createDraftReceipt(diner.id, 'file:///three.jpg');
    await saveReceipt(third, diner.id, {
      restaurantName: 'Curry House',
      subtotal: 8,
      total: 10,
      totalCalories: 700,
      locationCity: 'Austin',
    });

    const names = await fetchScannedRestaurantNames(diner.id);
    expect(names.sort()).toEqual(['Curry House', 'Taco Stand']);
  });
});
