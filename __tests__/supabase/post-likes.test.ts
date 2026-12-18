import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218050000_post_likes.sql'),
  'utf8'
);

describe('post likes migration', () => {
  it('keeps one like per diner and recounts the post', () => {
    expect(migration).toMatch(/PRIMARY KEY \(post_id, user_id\)/);
    expect(migration).toMatch(/USING \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/WITH CHECK \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/NEW\.likes_count := 0/);
    expect(migration).toMatch(/SELECT COUNT\(\*\)::INT/);
    expect(migration).toMatch(/AFTER INSERT OR DELETE ON public\.post_likes/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.sync_post_likes_count\(\) FROM PUBLIC/);
  });
});
