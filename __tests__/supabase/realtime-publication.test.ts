import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(
  join(__dirname, '../../supabase/migrations/20261212040000_realtime_publication.sql'),
  'utf8'
);

describe('realtime publication migration', () => {
  it('adds the synced tables and keeps full replica identity', () => {
    expect(migration).toMatch(/supabase_realtime/);
    for (const table of ['users', 'user_badges', 'receipts', 'line_items', 'posts']) {
      expect(migration).toContain(`'${table}'`);
    }
    expect(migration).toMatch(/REPLICA IDENTITY FULL/);
    expect(migration).toMatch(/duplicate_object/);
  });
});
