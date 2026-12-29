import { readFileSync } from 'node:fs';
import path from 'node:path';

const sql = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261229124000_offline_scan_queue.sql'),
  'utf8',
);

describe('offline scan queue migration', () => {
  it('adds a nullable client_request_id with a unique key per user', () => {
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS client_request_id uuid/);
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS receipts_user_id_client_request_id_uidx/,
    );
    expect(sql).toMatch(/ON public\.receipts \(user_id, client_request_id\)/);
    expect(sql).toMatch(/WHERE client_request_id IS NOT NULL/);
  });
});
