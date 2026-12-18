import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261218080000_user_follows.sql'),
  'utf8'
);

describe('user follows migration', () => {
  it('keeps one follow per pair and blocks a self follow', () => {
    expect(migration).toMatch(/PRIMARY KEY \(follower_id, following_id\)/);
    expect(migration).toMatch(/follower_id <> following_id/);
    expect(migration).toMatch(/USING \(true\)/);
    expect(migration).toMatch(/WITH CHECK \(auth\.uid\(\) = follower_id\)/);
    expect(migration).toMatch(/USING \(auth\.uid\(\) = follower_id\)/);
  });
});
