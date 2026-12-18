import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218070000_post_comments.sql'),
  'utf8'
);

describe('post comments migration', () => {
  it('lets a diner comment, keeps the name, and recounts the post', () => {
    expect(migration).toMatch(/USING \(true\)/);
    expect(migration).toMatch(/WITH CHECK \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/USING \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/NEW\.display_name := author_name/);
    expect(migration).toMatch(/NEW\.comments_count := 0/);
    expect(migration).toMatch(/char_length\(NEW\.body\) > 280/);
    expect(migration).toMatch(/AFTER INSERT OR DELETE ON public\.post_comments/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.sync_post_comments_count\(\) FROM PUBLIC/);
  });
});
