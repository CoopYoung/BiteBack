import { fetchPriceOutlookData, fetchRestaurantSpots, saveReceipt, setItemTagVote } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import {
  createTestUser,
  removeUser,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';
import { execFileSync } from 'node:child_process';

function sqlKey(fn: 'restaurant_key' | 'city_key', value: string): string {
  const raw = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8' });
  const db = raw
    .split('\n')
    .map((line) => line.match(/^(?:export\s+)?DB_URL=(?:"([^"]*)"|'([^']*)'|(.*))$/))
    .find((match) => match);
  const url = db?.[1] ?? db?.[2] ?? db?.[3] ?? '';
  const parsed = new URL(url);
  return execFileSync(
    'psql',
    [
      '-h',
      parsed.hostname,
      '-p',
      parsed.port,
      '-U',
      decodeURIComponent(parsed.username),
      '-d',
      parsed.pathname.replace(/^\//, ''),
      '-t',
      '-A',
      '-c',
      `SELECT public.${fn}($key$${value}$key$)`,
    ],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(parsed.password) } },
  ).trim();
}

describe('restaurant and city keys', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('keeps the SQL keys in sync with the TypeScript helpers', () => {
    const samples = ['Chipotle', 'chipotle ', 'CHIPOTLE  Mexican Grill', ' Austin ', 'New  York', '   '];
    for (const sample of samples) {
      expect(sqlKey('restaurant_key', sample)).toBe(restaurantKey(sample));
      expect(sqlKey('city_key', sample)).toBe(cityKey(sample));
    }
  });

  it('groups name variants into one restaurant and filters spots by city', async () => {
    const diner = await createTestUser('Austin');
    const other = await createTestUser('Dallas');
    created.push(diner, other);
    await useApiAs(diner);

    const stamp = Date.now().toString(36);
    const canonical = `Chipotle ${stamp}`;
    const variant = `  ${canonical.toUpperCase()}  `;
    const spaced = `${canonical}   Grill`;

    const first = await createDraftReceipt(diner.id, 'file:///one.jpg');
    await saveReceipt(first, diner.id, {
      restaurantName: canonical,
      subtotal: 8,
      total: 10,
      totalCalories: 2000,
      locationCity: 'Austin',
    });
    await diner.client.from('line_items').insert({
      receipt_id: first,
      item_name: 'Bowl',
      price: 8,
      calories: 700,
    });

    await useApiAs(other);
    const second = await createDraftReceipt(other.id, 'file:///two.jpg');
    await saveReceipt(second, other.id, {
      restaurantName: variant,
      subtotal: 8,
      total: 10,
      totalCalories: 900,
      locationCity: 'austin',
    });
    await other.client.from('line_items').insert({
      receipt_id: second,
      item_name: 'Bowl',
      price: 10,
      calories: 500,
    });

    const dallas = await createDraftReceipt(other.id, 'file:///three.jpg');
    await saveReceipt(dallas, other.id, {
      restaurantName: spaced,
      subtotal: 8,
      total: 10,
      totalCalories: 400,
      locationCity: 'Dallas',
    });
    await useApiAs(diner);

    const { error: reviewError } = await diner.client.from('restaurant_reviews').insert({
      user_id: diner.id,
      restaurant_name: variant,
      restaurant_key: 'wrong',
      rating: 5,
      body: 'Same place',
      display_name: 'ignored',
    });
    expect(reviewError).toBeNull();

    const { data: reviews } = await diner.client
      .from('restaurant_reviews')
      .select('restaurant_key')
      .eq('restaurant_key', restaurantKey(canonical));
    expect(reviews).toEqual([{ restaurant_key: restaurantKey(canonical) }]);

    const { error: favoriteError } = await diner.client.from('restaurant_favorites').insert({
      user_id: diner.id,
      restaurant_name: variant,
      restaurant_key: 'wrong',
    });
    expect(favoriteError).toBeNull();
    const { data: favorites } = await diner.client
      .from('restaurant_favorites')
      .select('restaurant_key, restaurant_name')
      .eq('user_id', diner.id);
    expect(favorites?.[0]?.restaurant_key).toBe(restaurantKey(canonical));
    expect(favorites?.[0]?.restaurant_name).toBe(canonical.toUpperCase());

    await setItemTagVote({
      userId: diner.id,
      restaurantName: variant,
      itemName: 'Bowl',
      tag: 'fresh',
      vote: 1,
    });
    const { data: tallies } = await diner.client
      .from('item_tag_tallies')
      .select('restaurant_name, up_votes')
      .eq('restaurant_name', restaurantKey(canonical))
      .eq('tag', 'fresh');
    expect(tallies).toEqual([{ restaurant_name: restaurantKey(canonical), up_votes: 1 }]);

    const outlook = await fetchPriceOutlookData(variant, 'AUSTIN');
    const bowl = outlook.history.filter((point) => point.itemName === 'bowl');
    expect(bowl.length).toBeGreaterThan(0);
    expect(bowl[0]?.sampleCount).toBe(2);

    const austinSpots = await fetchRestaurantSpots({ city: 'AUSTIN' });
    const austinMatch = austinSpots.filter(
      (spot) => restaurantKey(spot.restaurantName) === restaurantKey(canonical),
    );
    expect(austinMatch).toHaveLength(1);
    expect(austinMatch[0]?.scanCount).toBe(2);
    expect(austinMatch[0]?.bestScore).toBe(200);
    expect(austinSpots.every((spot) => cityKey(spot.city) === 'austin' || spot.city === '')).toBe(true);

    const { data: dallasPage, error: dallasError } = await diner.client.rpc('list_restaurant_spots', {
      p_city: 'dallas',
      p_limit: 50,
      p_offset: 0,
    });
    expect(dallasError).toBeNull();
    const dallasNames = ((dallasPage ?? []) as Array<{ restaurant_name: string }>).map(
      (row) => restaurantKey(row.restaurant_name),
    );
    expect(dallasNames).toContain(restaurantKey(spaced));
    expect(dallasNames).not.toContain(restaurantKey(canonical));

    const { data: unpaged, error: unpagedError } = await diner.client.rpc('list_restaurant_spots');
    expect(unpagedError).toBeNull();
    expect(Array.isArray(unpaged)).toBe(true);

    const { data: page, error: pageError } = await diner.client.rpc('list_restaurant_spots', {
      p_city: '',
      p_limit: 1,
      p_offset: 0,
    });
    expect(pageError).toBeNull();
    expect(page).toHaveLength(1);
  });
});
