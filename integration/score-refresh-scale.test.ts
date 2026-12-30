import { execFileSync } from 'node:child_process';
import {
  createTestUser,
  removeUser,
  service,
  signOutApi,
  useApiAs,
  type TestUser,
} from './helpers';
import { saveMealRating, saveReceipt } from '@/lib/api';
import { createDraftReceipt } from '@/lib/services/receipt';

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

function scoreFingerprint(): string {
  return query(`
    SELECT COALESCE(string_agg(row, '|' ORDER BY row), '')
    FROM (
      SELECT restaurant_key || ':' || city_key || ':' || score::text || ':' ||
             raw_score::text || ':' || band || ':' || confidence || ':' ||
             sample_count::text || ':' || COALESCE(value_score::text, '') || ':' ||
             COALESCE(consistency_score::text, '') AS row
      FROM public.restaurant_bitter_scores
      UNION ALL
      SELECT restaurant_key || ':' || city_key || ':' || item_key || ':' || score::text || ':' ||
             raw_score::text || ':' || sample_count::text || ':' ||
             COALESCE(consistency_score::text, '')
      FROM public.item_bitter_scores
    ) s
  `);
}

describe('score refresh scale', () => {
  const created: TestUser[] = [];

  afterEach(async () => {
    await signOutApi();
    await Promise.all(created.splice(0).map((user) => removeUser(user.id)));
  });

  it('matches a full rebuild after an incremental city refresh', async () => {
    const city = `Scale ${Date.now().toString(36)}`;
    const ada = await createTestUser(city);
    const nia = await createTestUser(city);
    created.push(ada, nia);

    const adaMeal = await saveScoredReceipt(ada, 'Scale Grill', city, 1600);
    await saveScoredReceipt(nia, 'Scale Grill', city, 700);
    await ada.client.from('line_items').insert({
      receipt_id: adaMeal,
      item_name: 'Scale Bowl',
      price: 8,
      quantity: 1,
      calories: 900,
    });
    await useApiAs(ada);
    await saveMealRating({
      userId: ada.id,
      receiptId: adaMeal,
      taste: 5,
      quality: 4,
      portion: 5,
      wouldOrderAgain: true,
    });

    query(`SELECT public.sync_bitter_score_dirty(ARRAY['${city.toLowerCase()}'])`);
    query(`SELECT public.refresh_bitter_scores_incremental()`);
    const incremental = scoreFingerprint();
    query(`SELECT public.refresh_bitter_scores_full()`);
    expect(scoreFingerprint()).toBe(incremental);
  });

  it('keeps hidden authors out of incremental scores and denies client refresh helpers', async () => {
    const city = `Hide ${Date.now().toString(36)}`;
    const ada = await createTestUser(city);
    const nia = await createTestUser(city);
    created.push(ada, nia);
    await saveScoredReceipt(ada, 'Hide Grill', city, 1500);
    await saveScoredReceipt(nia, 'Hide Grill', city, 800);

    const before = query(`
      SELECT sample_count::text
      FROM public.restaurant_bitter_scores
      WHERE restaurant_key = 'hide grill' AND city_key = '${city.toLowerCase()}'
    `);
    expect(Number(before)).toBeGreaterThanOrEqual(2);

    const moderator = await createTestUser(city);
    created.push(moderator);
    const { error: roleError } = await service
      .from('user_roles')
      .insert({ user_id: moderator.id, role: 'moderator' });
    expect(roleError).toBeNull();
    const hidden = await moderator.client.rpc('hide_content_target', {
      p_target_type: 'user',
      p_target_id: nia.id,
    });
    expect(hidden.error).toBeNull();
    query(`SELECT public.refresh_bitter_scores_incremental()`);

    const after = query(`
      SELECT sample_count::text
      FROM public.restaurant_bitter_scores
      WHERE restaurant_key = 'hide grill' AND city_key = '${city.toLowerCase()}'
    `);
    expect(Number(after)).toBe(1);

    const anon = await ada.client.rpc('refresh_bitter_scores_incremental');
    expect(anon.error).not.toBeNull();
    const full = await ada.client.rpc('refresh_bitter_scores_full');
    expect(full.error).not.toBeNull();
  });
});
