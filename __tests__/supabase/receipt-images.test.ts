import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261212200000_private_receipt_images.sql'),
  'utf8'
);

describe('private receipt image migration', () => {
  it('keeps the bucket private and does not delete storage rows from SQL', () => {
    expect(migration).toMatch(/'receipt-images'/);
    expect(migration).toMatch(/public = false/);
    expect(migration).toMatch(/Users can read own receipt images/);
    expect(migration).toMatch(/Users can update own receipt images/);
    expect(migration).toMatch(/DROP POLICY IF EXISTS "Anyone can read receipt images"/);
    expect(migration).toMatch(/\(storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
    expect(migration).not.toMatch(/DELETE FROM storage\.objects/);
  });
});
