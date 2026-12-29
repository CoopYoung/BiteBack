import { createClient } from '@supabase/supabase-js';
import { fetchMyMonthlyInsights, setMyMonthlyBudget } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import { saveReceipt } from '@/lib/api';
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
    calories: number;
    createdAt?: string;
    receiptDate?: string | null;
    items?: Array<{ item_name: string; price: number; calories: number; quantity?: number }>;
  },
): Promise<string> {
  const receiptId = await createDraftReceipt(user.id, 'file:///insights.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: params.restaurantName,
    subtotal: params.total,
    total: params.total,
    totalCalories: params.calories,
    locationCity: params.city,
    receiptDate: params.receiptDate,
  });
  if (params.items && params.items.length > 0) {
    const { error: itemError } = await user.client.from('line_items').insert(
      params.items.map((item) => ({
        receipt_id: receiptId,
        item_name: item.item_name,
        price: item.price,
        quantity: item.quantity ?? 1,
        calories: item.calories,
      })),
    );
    if (itemError) throw new Error(itemError.message);
  }
  if (params.createdAt) {
    const { error } = await service
      .from('receipts')
      .update({ created_at: params.createdAt })
      .eq('id', receiptId);
    if (error) throw new Error(error.message);
  }
  return receiptId;
}

describe('monthly budget and insights', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('lets the owner set a budget and hides it from another diner', async () => {
    const owner = await createTestUser('Austin');
    const viewer = await createTestUser('Chicago');
    created.push(owner, viewer);
    await useApiAs(owner);

    await expect(setMyMonthlyBudget(owner.id, 0)).rejects.toThrow();
    await expect(setMyMonthlyBudget(owner.id, 100000.01)).rejects.toThrow();
    await expect(setMyMonthlyBudget(owner.id, 180)).resolves.toBe(180);

    const { data: mine } = await owner.client
      .from('user_budgets')
      .select('monthly_amount')
      .eq('user_id', owner.id);
    expect(Number(mine?.[0]?.monthly_amount)).toBe(180);

    const { data: leaked } = await viewer.client.from('user_budgets').select('monthly_amount');
    expect(leaked ?? []).toEqual([]);

    const { error: spoof } = await viewer.client.from('user_budgets').insert({
      user_id: owner.id,
      monthly_amount: 10,
    });
    expect(spoof).not.toBeNull();

    const insights = await fetchMyMonthlyInsights(owner.id);
    expect(insights.budget).toBe(180);

    await useApiAs(viewer);
    const theirs = await fetchMyMonthlyInsights(viewer.id);
    expect(theirs.budget).toBeNull();
    expect(theirs.spent).toBe(0);

    const url = process.env.EXPO_PUBLIC_SUPABASE_URL as string;
    const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string;
    const anon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error: anonInsights } = await anon.rpc('get_my_monthly_insights', {
      p_month: '2026-12-01',
    });
    expect(anonInsights).not.toBeNull();
    const { error: anonBudget } = await anon.rpc('set_my_monthly_budget', { p_amount: 20 });
    expect(anonBudget).not.toBeNull();
  });

  it('excludes drafts, uses local month bounds, and computes savings versus the median', async () => {
    const diner = await createTestUser('Chicago');
    created.push(diner);
    await diner.client.from('users').update({ time_zone: 'America/Chicago' }).eq('id', diner.id);
    await useApiAs(diner);

    const stamp = Date.now().toString(36);
    const restaurant = `Insight Grill ${stamp}`;

    await createDraftReceipt(diner.id, 'file:///draft.jpg');

    await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Chicago',
      total: 10,
      calories: 1800,
      createdAt: '2026-12-01T06:30:00.000Z',
      items: [{ item_name: 'Combo', price: 8, calories: 900 }],
    });
    await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Chicago',
      total: 12,
      calories: 360,
      createdAt: '2026-12-01T05:30:00.000Z',
    });

    const crowd = await createTestUser('Chicago');
    created.push(crowd);
    await useApiAs(crowd);
    await saveScoredReceipt(crowd, {
      restaurantName: restaurant,
      city: 'Chicago',
      total: 16,
      calories: 800,
      createdAt: '2026-12-02T18:00:00.000Z',
      items: [{ item_name: 'Combo', price: 12, calories: 800 }],
    });

    await useApiAs(diner);
    const december = await fetchMyMonthlyInsights(diner.id, '2026-12-01');
    expect(december.receiptCount).toBe(1);
    expect(december.spent).toBe(10);
    expect(december.avgCaloriesPerDollar).toBe(180);
    expect(december.topMeals).toHaveLength(1);
    expect(december.topMeals[0]?.caloriesPerDollar).toBe(180);
    // Crowd average of 8 and 12 is 10, so paying 8 saves 2.
    expect(december.savedVsMedian).toBe(2);

    const november = await fetchMyMonthlyInsights(diner.id, '2026-11-01');
    expect(november.receiptCount).toBe(1);
    expect(november.spent).toBe(12);

    await setMyMonthlyBudget(diner.id, 5);
    const withBudget = await fetchMyMonthlyInsights(diner.id, '2026-12-01');
    expect(withBudget.budget).toBe(5);
    expect(withBudget.projectedSpend).toBeGreaterThan(0);
  });

  it('leaves poor-value meals off the best-value list', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    await useApiAs(diner);
    await saveScoredReceipt(diner, {
      restaurantName: 'Best Burger',
      city: 'Austin',
      total: 10,
      calories: 1800,
      receiptDate: '2026-12-08',
    });
    await saveScoredReceipt(diner, {
      restaurantName: 'Sample Salad',
      city: 'Austin',
      total: 13,
      calories: 390,
      receiptDate: '2026-12-09',
    });
    const insights = await fetchMyMonthlyInsights(diner.id, '2026-12-01');
    expect(insights.topMeals.map((meal) => meal.restaurantName)).toEqual(['Best Burger']);
    expect(insights.topMeals.some((meal) => meal.caloriesPerDollar < 50)).toBe(false);
  });

  it('denies authenticated execute on budget helpers that are not client RPCs', async () => {
    const diner = await createTestUser('Austin');
    created.push(diner);
    const { error: clampError } = await diner.client.rpc('clamp_median_savings', {
      p_median: 10,
      p_price: 4,
    });
    expect(clampError).not.toBeNull();
    const { error: maxError } = await diner.client.rpc('monthly_budget_max');
    expect(maxError).not.toBeNull();
  });
});

describe('monthly insights savings count quantity', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('multiplies the per-unit median gap by the line quantity', async () => {
    const diner = await createTestUser('Chicago');
    created.push(diner);
    await useApiAs(diner);
    const stamp = Date.now().toString(36);
    const restaurant = `Qty Grill ${stamp}`;

    await saveScoredReceipt(diner, {
      restaurantName: restaurant,
      city: 'Chicago',
      total: 30,
      calories: 900,
      receiptDate: '2026-12-05',
      items: [{ item_name: 'Burger', price: 10, calories: 300, quantity: 3 }],
    });

    const crowd = await createTestUser('Chicago');
    created.push(crowd);
    await useApiAs(crowd);
    await saveScoredReceipt(crowd, {
      restaurantName: restaurant,
      city: 'Chicago',
      total: 12,
      calories: 300,
      receiptDate: '2026-12-06',
      items: [{ item_name: 'Burger', price: 12, calories: 300 }],
    });

    await useApiAs(diner);
    const december = await fetchMyMonthlyInsights(diner.id, '2026-12-01');
    // Crowd average of unit prices 10 and 12 is 11. Paying 10 saves 1 per unit, times 3.
    expect(december.savedVsMedian).toBe(3);
  });
});
