import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { saveMealRating, saveReceipt, searchCityDishes, setUserBlock, type DishSearchCursor } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';

function anonClient() {
  return createClient(
    process.env.EXPO_PUBLIC_SUPABASE_URL as string,
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY as string,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

function connectionArgs(): { args: string[]; env: NodeJS.ProcessEnv } {
  const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
  const values: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const match = line.match(/^(?:export\s+)?([A-Z0-9_]+)=(?:"([^"]*)"|'([^']*)'|(.*))$/);
    if (!match) continue;
    values[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  if (!values.DB_URL) throw new Error('supabase status did not return DB_URL');
  const url = new URL(values.DB_URL);
  return {
    args: [
      '-h', url.hostname, '-p', url.port,
      '-U', decodeURIComponent(url.username),
      '-d', url.pathname.replace(/^\//, ''),
      '-t', '-A', '-v', 'ON_ERROR_STOP=1',
    ],
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) },
  };
}

function query(sql: string): string {
  const { args, env } = connectionArgs();
  return execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8', env }).trim();
}

async function saveDish(
  user: TestUser,
  restaurant: string,
  city: string,
  item: string,
  price: number,
  calories: number,
  receiptTotal = price,
): Promise<{ receiptId: string; lineItemId: string }> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: receiptTotal,
    total: receiptTotal,
    totalCalories: calories,
    locationCity: city,
  });
  const { data, error } = await user.client
    .from('line_items')
    .insert({
      receipt_id: receiptId,
      item_name: item,
      price,
      quantity: 1,
      calories,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error(error?.message ?? 'line item insert failed');
  return { receiptId, lineItemId: data.id as string };
}

describe('city dish search', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
    await service.from('city_dish_scores').delete().like('city_key', 'dishville%');
    await service.from('city_dish_scores').delete().like('city_key', 'blockdish%');
    await service.from('city_dish_scores').delete().like('city_key', 'indexdish%');
    await service.from('city_dish_scores').delete().like('city_key', 'pagedish%');
    await service.from('city_dish_scores').delete().like('city_key', 'refreshdish%');
  });

  it('searches visible city dishes, pages with a keyset, and hides private rows', async () => {
    const city = `Dishville ${Date.now().toString(36)}`;
    const diners = await Promise.all([
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
      createTestUser(city),
    ]);
    created.push(...diners);
    for (const diner of diners) {
      await saveDish(diner, 'Crowd Kitchen', city, 'Chicken Burrito', 8.5, 920);
      await saveDish(diner, 'Quiet Gem', city, 'chicken burrito', 7.25, 880);
    }
    await saveDish(diners[0], 'Quiet Gem', city, 'One-off taco', 4, 300);

    const anon = anonClient();
    const anonSearch = await anon.rpc('search_city_dishes', {
      p_city: city,
      p_query: 'burrito',
    });
    expect(anonSearch.error).not.toBeNull();

    await useApiAs(diners[0]);
    const first = await searchCityDishes(city, 'BURRITO', { limit: 1, sort: 'bitter' });
    expect(first).toHaveLength(1);
    expect(first[0]?.itemName.toLowerCase()).toContain('burrito');
    expect(first[0]).not.toHaveProperty('userId');
    const second = await searchCityDishes(city, 'burrito', {
      limit: 1,
      sort: 'bitter',
      cursor: {
        rankBucket: first[0].rankBucket,
        sortValue: first[0].sortValue,
        restaurantKey: first[0].restaurantKey,
        itemKey: first[0].itemKey,
      },
    });
    expect(second).toHaveLength(1);
    expect(`${second[0]?.restaurantKey}|${second[0]?.itemKey}`).not.toBe(
      `${first[0]?.restaurantKey}|${first[0]?.itemKey}`,
    );

    const sparse = await searchCityDishes(city, 'taco');
    expect(sparse).toEqual([]);

    const priced = await searchCityDishes(city, 'burrito', { maxPrice: 8, sort: 'price' });
    expect(priced.every((row) => (row.typicalPrice ?? 99) <= 8)).toBe(true);

    const receipts = await diners[0].client.from('receipts').select('id, user_id, image_url');
    expect((receipts.data ?? []).every((row) => row.user_id === diners[0].id)).toBe(true);

    const forged = await diners[0].client.from('city_dish_scores').insert({
      city_key: 'dishville',
      restaurant_key: 'forged',
      item_key: 'forged',
      score: 99,
      band: 'sweet',
      confidence: 'high',
      sample_count: 9,
    });
    expect(forged.error).not.toBeNull();
  });

  it('drops hidden and blocked authors from dish aggregates', async () => {
    const city = `Blockdish ${Date.now().toString(36)}`;
    const viewer = await createTestUser(city);
    const blocked = await createTestUser(city);
    const hidden = await createTestUser(city);
    const other = await createTestUser(city);
    const moderator = await createTestUser(city);
    created.push(viewer, blocked, hidden, other, moderator);

    await saveDish(viewer, 'Safe Grill', city, 'Veggie bowl', 9, 700);
    await saveDish(other, 'Safe Grill', city, 'Veggie bowl', 9, 720);
    await saveDish(blocked, 'Safe Grill', city, 'Veggie bowl', 9, 100);
    await saveDish(hidden, 'Hidden Grill', city, 'Veggie bowl', 9, 700);
    await saveDish(hidden, 'Hidden Grill', city, 'Veggie bowl', 9, 710);

    const role = await service.from('user_roles').insert({ user_id: moderator.id, role: 'moderator' });
    expect(role.error).toBeNull();
    const hide = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'user',
      p_target_id: hidden.id,
    });
    expect(hide.error).toBeNull();

    await useApiAs(viewer);
    await setUserBlock(viewer.id, blocked.id, true);
    const rows = await searchCityDishes(city, 'bowl');
    expect(rows.some((row) => row.restaurantKey === 'hidden grill')).toBe(false);
    const safe = rows.find((row) => row.restaurantKey === 'safe grill');
    expect(safe?.sampleCount).toBe(2);
    expect(safe?.typicalCalories).toBeGreaterThan(600);
  });

  it('uses city dish indexes for a name search', async () => {
    const city = `Indexdish ${Date.now().toString(36)}`;
    const diners = await Promise.all([createTestUser(city), createTestUser(city)]);
    created.push(...diners);
    for (let index = 0; index < 12; index += 1) {
      await saveDish(diners[index % 2], `Index Grill ${index}`, city, `Chicken burrito ${index}`, 8, 800);
      await saveDish(diners[index % 2], `Index Grill ${index}`, city, `Chicken burrito ${index}`, 8.5, 820);
    }
    query(`ANALYZE public.city_dish_scores`);
    const plan = query(`
      EXPLAIN
      SELECT item_key, restaurant_key
      FROM public.city_dish_scores
      WHERE city_key = '${city.toLowerCase()}'
        AND item_key ILIKE '%chicken%'
    `);
    expect(plan.toLowerCase()).toMatch(/city_dish_scores_city_item_idx|city_dish_scores_item_trgm_idx|index/);
  });

  it('pages by price through dishes with no typical price without repeats', async () => {
    const city = `Pagedish ${Date.now().toString(36)}`;
    const diners = await Promise.all([createTestUser(city), createTestUser(city)]);
    created.push(...diners);
    for (const diner of diners) {
      await saveDish(diner, 'Cheap Kitchen', city, 'Cheap taco', 2, 300);
      await saveDish(diner, 'Paid Kitchen', city, 'Paid taco', 5, 300);
      await saveDish(diner, 'Free Kitchen', city, 'Freebie taco', 0, 300, 6);
      await saveDish(diner, 'Gift Kitchen', city, 'Freebie taco', 0, 300, 6);
    }

    await useApiAs(diners[0]);
    const seen: string[] = [];
    let cursor: DishSearchCursor | null = null;
    for (let page = 0; page < 6; page += 1) {
      const rows = await searchCityDishes(city, 'taco', { limit: 1, sort: 'price', cursor });
      if (rows.length === 0) break;
      seen.push(rows[0].restaurantKey);
      const last = rows[rows.length - 1];
      cursor = {
        rankBucket: last.rankBucket,
        sortValue: last.sortValue,
        restaurantKey: last.restaurantKey,
        itemKey: last.itemKey,
      };
    }
    expect(seen).toEqual(['cheap kitchen', 'paid kitchen', 'free kitchen', 'gift kitchen']);

    const direct = await diners[0].client.from('city_dish_scores').select('item_key').eq('city_key', city.toLowerCase());
    expect(direct.error).not.toBeNull();
  });

  it('refreshes dish scores after a receipt or rating change and skips excluded ratings', async () => {
    const hook = query(`
      SELECT pg_get_functiondef('public.refresh_bitter_scores(text[])'::regprocedure)
    `);
    expect(hook).toContain('refresh_city_dish_scores');

    const city = `Refreshdish ${Date.now().toString(36)}`;
    const cityKey = city.toLowerCase();
    const ada = await createTestUser(city);
    const nia = await createTestUser(city);
    created.push(ada, nia);

    const adaMeal = await saveDish(ada, 'Hook Kitchen', city, 'Hook burrito', 8, 800);
    await saveDish(nia, 'Hook Kitchen', city, 'Hook burrito', 9, 820);

    const before = query(`
      SELECT sample_count::text || '|' || score::text
      FROM public.city_dish_scores
      WHERE city_key = '${cityKey}'
        AND restaurant_key = 'hook kitchen'
        AND item_key = 'hook burrito'
    `);
    expect(before.startsWith('2|')).toBe(true);

    await saveDish(ada, 'Hook Kitchen', city, 'Hook burrito', 8.5, 810);
    const afterReceipt = query(`
      SELECT sample_count::text
      FROM public.city_dish_scores
      WHERE city_key = '${cityKey}'
        AND restaurant_key = 'hook kitchen'
        AND item_key = 'hook burrito'
    `);
    expect(afterReceipt).toBe('3');

    await useApiAs(ada);
    await saveMealRating({
      userId: ada.id,
      receiptId: adaMeal.receiptId,
      lineItemId: adaMeal.lineItemId,
      taste: 1,
      quality: 1,
      portion: 1,
    });
    const niaMeal = query(`
      SELECT r.id::text || '|' || li.id::text
      FROM public.receipts r
      JOIN public.line_items li ON li.receipt_id = r.id
      WHERE r.user_id = '${nia.id}'
        AND r.restaurant_key = 'hook kitchen'
      LIMIT 1
    `);
    const [niaReceiptId, niaLineId] = niaMeal.split('|');
    await useApiAs(nia);
    await saveMealRating({
      userId: nia.id,
      receiptId: niaReceiptId,
      lineItemId: niaLineId,
      taste: 5,
      quality: 5,
      portion: 5,
    });

    const scored = query(`
      SELECT d.score::text || '|' || i.score::text || '|' || d.sample_count::text
      FROM public.city_dish_scores d
      JOIN public.item_bitter_scores i
        ON i.city_key = d.city_key
       AND i.restaurant_key = d.restaurant_key
       AND i.item_key = d.item_key
      WHERE d.city_key = '${cityKey}'
        AND d.restaurant_key = 'hook kitchen'
        AND d.item_key = 'hook burrito'
    `);
    const [dishScore, itemScore, sampleBeforeExclude] = scored.split('|');
    expect(dishScore).toBe(itemScore);

    const { error: excludeError } = await service
      .from('meal_ratings')
      .update({ score_excluded: true })
      .eq('user_id', ada.id)
      .eq('item_key', 'hook burrito');
    expect(excludeError).toBeNull();
    query(`SELECT public.refresh_bitter_scores(ARRAY['${cityKey}'])`);

    const afterExclude = query(`
      SELECT d.score::text || '|' || i.score::text || '|' || d.sample_count::text || '|' || i.sample_count::text
      FROM public.city_dish_scores d
      JOIN public.item_bitter_scores i
        ON i.city_key = d.city_key
       AND i.restaurant_key = d.restaurant_key
       AND i.item_key = d.item_key
      WHERE d.city_key = '${cityKey}'
        AND d.restaurant_key = 'hook kitchen'
        AND d.item_key = 'hook burrito'
    `);
    const [nextDish, nextItem, nextSample, itemSample] = afterExclude.split('|');
    expect(nextDish).toBe(nextItem);
    expect(Number(nextDish)).toBeGreaterThan(Number(dishScore));
    expect(Number(nextSample)).toBeLessThanOrEqual(Number(sampleBeforeExclude));
    expect(Number(nextSample)).toBeGreaterThanOrEqual(2);
    expect(Number(itemSample)).toBeGreaterThanOrEqual(2);

    for (let index = 0; index < 5; index += 1) {
      await saveDish(ada, 'Hook Kitchen', city, 'Hook burrito', 8, 800);
    }
    const capped = query(`
      SELECT sample_count::text
      FROM public.city_dish_scores
      WHERE city_key = '${cityKey}'
        AND restaurant_key = 'hook kitchen'
        AND item_key = 'hook burrito'
    `);
    expect(Number(capped)).toBeLessThanOrEqual(5);
  });
});
