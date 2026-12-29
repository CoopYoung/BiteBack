import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218090000_notifications.sql'),
  'utf8'
);

describe('notifications migration', () => {
  it('lets the database write alerts and the recipient mark them read', () => {
    expect(migration).toMatch(/kind IN \('like', 'comment', 'follow'\)/);
    expect(migration).toMatch(/USING \(auth\.uid\(\) = user_id\)/);
    expect(migration).toMatch(/owner <> NEW\.user_id/);
    expect(migration).toMatch(/kind = 'like'/);
    expect(migration).toMatch(/kind = 'follow'/);
    expect(migration).toMatch(/NEW\.read_at := now\(\)/);
    expect(migration).toMatch(/AFTER INSERT ON public\.post_likes/);
    expect(migration).toMatch(/AFTER INSERT ON public\.post_comments/);
    expect(migration).toMatch(/AFTER INSERT ON public\.user_follows/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.notify_follow\(\) FROM PUBLIC/);
  });
});
