import { createClient } from '@supabase/supabase-js';
import {
  fetchDiscoverCities,
  fetchDiscoverList,
  fetchRestaurantBitterWeeks,
  saveReceipt,
  searchCityRestaurants,
} from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';
import { utcWeekStart, shiftUtcWeek } from '@/lib/discover';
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

async function saveScoredReceipt(
  user: TestUser,
  restaurant: string,
  city: string,
  calories: number,
): Promise<string> {
  await useApiAs(user);
  const receiptId = await createDraftReceipt(user.id, 'file:///private.jpg');
  await saveReceipt(receiptId, user.id, {
    restaurantName: restaurant,
    subtotal: 8,
    total: 10,
    totalCalories: calories,
    locationCity: city,
  });
  return receiptId;
}

describe('discover and weekly bitter snapshots', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
    await service.from('restaurant_bitter_score_weeks').delete().eq('city_key', 'listville');
    await service.from('restaurant_bitter_scores').delete().eq('city_key', 'listville');
  });

  it('upserts the current UTC week when scores refresh, and blocks client writes', async () => {
    const ada = await createTestUser('Austin');
    created.push(ada);
    await saveScoredReceipt(ada, 'Snapshot Grill', 'Austin', 1600);

    const week = utcWeekStart();
    const first = await service
      .from('restaurant_bitter_score_weeks')
      .select('restaurant_key, city_key, week_start, score, band, sample_count')
      .eq('restaurant_key', 'snapshot grill')
      .eq('city_key', 'austin')
      .eq('week_start', week);
    expect(first.error).toBeNull();
    expect((first.data ?? []).length).toBe(1);

    const again = await service.rpc('snapshot_bitter_score_weeks', { p_city_keys: ['austin'] });
    expect(again.error).toBeNull();
    const second = await service
      .from('restaurant_bitter_score_weeks')
      .select('restaurant_key, week_start, score')
      .eq('restaurant_key', 'snapshot grill')
      .eq('week_start', week);
    expect((second.data ?? []).length).toBe(1);

    const anon = anonClient();
    const anonRead = await anon
      .from('restaurant_bitter_score_weeks')
      .select('restaurant_key, score, band, sample_count, week_start')
      .eq('restaurant_key', 'snapshot grill');
    expect(anonRead.error).toBeNull();
    expect((anonRead.data ?? []).length).toBeGreaterThan(0);

    const forged = await ada.client.from('restaurant_bitter_score_weeks').insert({
      restaurant_key: 'forged',
      city_key: 'austin',
      week_start: week,
      score: 99,
      band: 'sweet',
      sample_count: 9,
    });
    expect(forged.error).not.toBeNull();

    const anonSnap = await anon.rpc('snapshot_bitter_score_weeks');
    expect(anonSnap.error).not.toBeNull();
    const userSnap = await ada.client.rpc('snapshot_bitter_score_weeks');
    expect(userSnap.error).not.toBeNull();
  });

  it('classifies discover lists from aggregates and pages a city name search', async () => {
    const lookback = shiftUtcWeek(utcWeekStart(), -4);
    const week = utcWeekStart();
    const scores = [
      {
        restaurant_key: 'go grill',
        city_key: 'listville',
        restaurant_name: 'Go Grill',
        city: 'Listville',
        score: 88,
        raw_score: 88,
        band: 'sweet',
        confidence: 'med',
        sample_count: 8,
      },
      {
        restaurant_key: 'gem grill',
        city_key: 'listville',
        restaurant_name: 'Gem Grill',
        city: 'Listville',
        score: 82,
        raw_score: 82,
        band: 'sweet',
        confidence: 'low',
        sample_count: 3,
      },
      {
        restaurant_key: 'slip grill',
        city_key: 'listville',
        restaurant_name: 'Slip Grill',
        city: 'Listville',
        score: 50,
        raw_score: 50,
        band: 'meh',
        confidence: 'med',
        sample_count: 6,
      },
      {
        restaurant_key: 'avoid grill',
        city_key: 'listville',
        restaurant_name: 'Avoid Grill',
        city: 'Listville',
        score: 22,
        raw_score: 22,
        band: 'bitter',
        confidence: 'med',
        sample_count: 6,
      },
    ];
    const inserted = await service.from('restaurant_bitter_scores').insert(scores);
    expect(inserted.error).toBeNull();

    const weeks = await service.from('restaurant_bitter_score_weeks').insert([
      {
        restaurant_key: 'slip grill',
        city_key: 'listville',
        week_start: lookback,
        score: 80,
        band: 'sweet',
        sample_count: 6,
      },
      {
        restaurant_key: 'go grill',
        city_key: 'listville',
        week_start: week,
        score: 88,
        band: 'sweet',
        sample_count: 8,
      },
    ]);
    expect(weeks.error).toBeNull();

    const anon = anonClient();
    const goNow = await anon.rpc('list_discover_restaurants', {
      p_city: 'Listville',
      p_list: 'go_now',
      p_limit: 20,
      p_offset: 0,
    });
    expect(goNow.error).toBeNull();
    expect((goNow.data ?? []).map((row: { restaurant_key: string }) => row.restaurant_key)).toEqual([
      'go grill',
    ]);

    const gems = await anon.rpc('list_discover_restaurants', {
      p_city: 'Listville',
      p_list: 'hidden_gems',
    });
    expect((gems.data ?? []).some((row: { restaurant_key: string }) => row.restaurant_key === 'gem grill')).toBe(
      true,
    );

    const slipping = await anon.rpc('list_discover_restaurants', {
      p_city: 'Listville',
      p_list: 'slipping',
    });
    expect(slipping.data?.[0]?.restaurant_key).toBe('slip grill');
    expect(Number(slipping.data?.[0]?.score_delta)).toBe(30);

    const avoid = await anon.rpc('list_discover_restaurants', {
      p_city: 'Listville',
      p_list: 'avoid',
    });
    expect((avoid.data ?? []).map((row: { restaurant_key: string }) => row.restaurant_key)).toEqual([
      'avoid grill',
    ]);

    const search = await anon.rpc('search_city_restaurants', {
      p_city: 'Listville',
      p_query: 'Grill',
      p_limit: 2,
      p_offset: 0,
    });
    expect(search.error).toBeNull();
    expect((search.data ?? []).length).toBe(2);
    const page2 = await anon.rpc('search_city_restaurants', {
      p_city: 'Listville',
      p_query: 'Grill',
      p_limit: 2,
      p_offset: 2,
    });
    expect((page2.data ?? []).length).toBe(2);

    const cities = await anon.rpc('list_discover_cities');
    expect((cities.data ?? []).some((row: { city_key: string }) => row.city_key === 'listville')).toBe(
      true,
    );

    const ada = await createTestUser('Listville');
    created.push(ada);
    await useApiAs(ada);
    const apiGo = await fetchDiscoverList('Listville', 'go_now');
    expect(apiGo.some((row) => row.restaurantKey === 'go grill')).toBe(true);
    const apiCities = await fetchDiscoverCities();
    expect(apiCities.some((row) => row.cityKey === 'listville')).toBe(true);
    const apiSearch = await searchCityRestaurants('Listville', 'Go');
    expect(apiSearch.some((row) => row.restaurantKey === 'go grill')).toBe(true);
    const history = await fetchRestaurantBitterWeeks('Go Grill', 'Listville');
    expect(history.some((row) => row.weekStart === week)).toBe(true);
  });

  it('removes public weekly history when the only author is hidden or deleted', async () => {
    const city = 'History Cleanup City';
    const ada = await createTestUser(city);
    const moderator = await createTestUser(city);
    created.push(ada, moderator);
    await saveScoredReceipt(ada, 'Hidden History Grill', city, 1600);

    const past = await service.from('restaurant_bitter_score_weeks').insert({
      restaurant_key: 'hidden history grill',
      city_key: 'history cleanup city',
      week_start: shiftUtcWeek(utcWeekStart(), -4),
      score: 70,
      band: 'solid',
      sample_count: 1,
    });
    expect(past.error).toBeNull();

    const before = await anonClient()
      .from('restaurant_bitter_score_weeks')
      .select('restaurant_key')
      .eq('city_key', 'history cleanup city');
    expect(before.data).toHaveLength(2);

    const role = await service
      .from('user_roles')
      .insert({ user_id: moderator.id, role: 'moderator' });
    expect(role.error).toBeNull();
    const hide = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'user',
      p_target_id: ada.id,
    });
    expect(hide.error).toBeNull();

    const afterHide = await anonClient()
      .from('restaurant_bitter_score_weeks')
      .select('restaurant_key')
      .eq('city_key', 'history cleanup city');
    expect(afterHide.error).toBeNull();
    expect(afterHide.data).toEqual([]);

    const removed = await createTestUser(city);
    created.push(removed);
    const removedReceipt = await saveScoredReceipt(removed, 'Deleted History Grill', city, 1200);
    const deletion = await service.from('receipts').delete().eq('id', removedReceipt);
    expect(deletion.error).toBeNull();
    const afterDelete = await anonClient()
      .from('restaurant_bitter_score_weeks')
      .select('restaurant_key')
      .eq('city_key', 'history cleanup city');
    expect(afterDelete.data).toEqual([]);
  });

  it('keeps high-volume restaurants out of hidden gems and matches literal search characters', async () => {
    const backslashName = "Back\\Slash";
    const make = (key: string, name: string, samples: number) => ({
      restaurant_key: key,
      city_key: 'listville',
      restaurant_name: name,
      city: 'Listville',
      score: 88,
      raw_score: 88,
      band: 'sweet',
      confidence: samples >= 15 ? 'high' : 'low',
      sample_count: samples,
    });
    const inserted = await service.from('restaurant_bitter_scores').insert([
      make('huge popular', 'Huge Popular', 1000),
      make('percent', '100% Noodles', 3),
      make('percent similar', '1000 Noodles', 3),
      make('underscore', 'Under_Score', 3),
      make('backslash', backslashName, 3),
    ]);
    expect(inserted.error).toBeNull();

    const gems = await anonClient().rpc('list_discover_restaurants', {
      p_city: 'Listville',
      p_list: 'hidden_gems',
    });
    expect(gems.error).toBeNull();
    const keys = ((gems.data ?? []) as { restaurant_key: string }[]).map(
      (row) => row.restaurant_key,
    );
    expect(keys).toContain('percent');
    expect(keys).not.toContain('huge popular');

    const names = async (query: string) =>
      (await searchCityRestaurants('Listville', query)).map((row) => row.restaurantName);
    expect(await names('%')).toEqual(['100% Noodles']);
    expect(await names('_')).toEqual(['Under_Score']);
    expect(await names(backslashName)).toEqual([backslashName]);
  });
});
