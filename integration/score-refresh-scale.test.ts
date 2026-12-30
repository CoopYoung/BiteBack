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
      UNION ALL
      SELECT 'rw:' || restaurant_key || ':' || city_key || ':' || week_start::text || ':' ||
             score::text || ':' || band || ':' || sample_count::text
      FROM public.restaurant_bitter_score_weeks
      UNION ALL
      SELECT 'cds:' || city_key || ':' || restaurant_key || ':' || item_key || ':' ||
             score::text || ':' || band || ':' || sample_count::text
      FROM public.city_dish_scores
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

  it('propagates sparse-city global_mean changes to weekly history and city_dish_scores', async () => {
    const tag = Date.now().toString(36);
    const sparseCity = `Sparse ${tag}`;
    const denseCity = `Dense ${tag}`;
    const ada = await createTestUser(sparseCity);
    const nia = await createTestUser(denseCity);
    created.push(ada, nia);

    const sparseMeal = await saveScoredReceipt(ada, 'Sparse Cafe', sparseCity, 1100);
    await ada.client.from('line_items').insert({
      receipt_id: sparseMeal,
      item_name: 'Sparse Bowl',
      price: 10,
      quantity: 1,
      calories: 1100,
    });
    query(`SELECT public.refresh_bitter_scores_full()`);

    // Insert a receipt + dish in another city to shift global_mean during a scoped refresh.
    const denseMeal = await saveScoredReceipt(nia, 'Dense Grill', denseCity, 4500);
    await nia.client.from('line_items').insert({
      receipt_id: denseMeal,
      item_name: 'Dense Plate',
      price: 10,
      quantity: 1,
      calories: 4500,
    });

    const afterScoped = scoreFingerprint();
    query(`SELECT public.refresh_bitter_scores_full()`);
    expect(afterScoped).toBe(scoreFingerprint());
  });

  it('does not block concurrent receipt writes to the same city while a refresh holds the lock', async () => {
    const city = `Conc ${Date.now().toString(36)}`;
    const cityKey = city.toLowerCase();
    const ada = await createTestUser(city);
    const nia = await createTestUser(city);
    created.push(ada, nia);

    const { args, env } = connectionArgs();
    const { spawn } = await import('node:child_process');
    const holder = spawn(
      'psql',
      [
        ...args,
        '-c',
        `BEGIN; SELECT public.bitter_refresh_cities(ARRAY['${cityKey}']); SELECT pg_sleep(1.5); COMMIT;`,
      ],
      { env },
    );

    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      const started = Date.now();
      await saveScoredReceipt(nia, 'Conc Grill', city, 950);
      const elapsedMs = Date.now() - started;
      // Should return quickly without waiting for the 1.5s holder transaction.
      expect(elapsedMs).toBeLessThan(1200);

      const dirty = query(
        `SELECT COUNT(*)::text FROM public.bitter_score_dirty_cities WHERE city_key = '${cityKey}'`,
      );
      expect(Number(dirty)).toBe(1);
    } finally {
      await new Promise<void>((resolve) => {
        holder.on('close', () => resolve());
      });
    }

    // Holder commits; dirty mark must survive because its clock_timestamp() > holder's started.
    const dirtyAfter = query(
      `SELECT COUNT(*)::text FROM public.bitter_score_dirty_cities WHERE city_key = '${cityKey}'`,
    );
    expect(Number(dirtyAfter)).toBe(1);

    query(`SELECT public.refresh_bitter_scores_incremental()`);
    const afterInc = scoreFingerprint();
    query(`SELECT public.refresh_bitter_scores_full()`);
    expect(afterInc).toBe(scoreFingerprint());
  });
});
