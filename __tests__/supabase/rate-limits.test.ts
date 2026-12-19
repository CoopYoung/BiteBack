import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218110000_write_rate_limits.sql'),
  'utf8'
);

describe('write rate limit migration', () => {
  it('caps posts, comments, likes, and follows for a signed-in diner', () => {
    expect(migration).toMatch(/auth\.role\(\) IS DISTINCT FROM 'authenticated'/);
    expect(migration).toMatch(/cap := 10/);
    expect(migration).toMatch(/cap := 30/);
    expect(migration).toMatch(/cap := 60/);
    expect(migration).toMatch(/BEFORE INSERT ON public\.posts/);
    expect(migration).toMatch(/BEFORE INSERT ON public\.post_comments/);
    expect(migration).toMatch(/BEFORE INSERT ON public\.post_likes/);
    expect(migration).toMatch(/BEFORE INSERT ON public\.user_follows/);
    expect(migration).toMatch(/Too many writes/);
    expect(migration).toMatch(/INSERT INTO public\.write_events/);
    expect(migration).toMatch(/REVOKE ALL ON TABLE public\.write_events/);
  });
});
