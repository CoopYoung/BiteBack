import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261212200000_private_receipt_images.sql'),
  'utf8'
);

describe('private receipt image migration', () => {
  it('keeps the bucket private and limits access to the owner folder', () => {
    expect(migration).toMatch(/'receipt-images'/);
    expect(migration).toMatch(/public\s*=\s*false|false,/);
    expect(migration).toMatch(/Users can read own receipt images/);
    expect(migration).toMatch(/Users can update own receipt images/);
    expect(migration).toMatch(/DROP POLICY IF EXISTS "Anyone can read receipt images"/);
    expect(migration).toMatch(/\(storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  });

  it('deletes the object when the receipt row is deleted', () => {
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.delete_receipt_image\(\)/);
    expect(migration).toMatch(/SET search_path = public, storage, pg_temp/);
    expect(migration).toMatch(/BEFORE DELETE ON public\.receipts/);
    expect(migration).toMatch(/OLD\.user_id::text \|\| '\/' \|\| OLD\.id::text/);
  });
});
