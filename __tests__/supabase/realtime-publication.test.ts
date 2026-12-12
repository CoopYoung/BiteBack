import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(
  join(__dirname, '../../supabase/migrations/20261212040000_realtime_publication.sql'),
  'utf8'
);

describe('realtime publication migration', () => {
  it('drops anon access to receipts and line items', () => {
    expect(migration).toMatch(/DROP POLICY IF EXISTS "Public can read receipts for leaderboards"/);
    expect(migration).toMatch(/DROP POLICY IF EXISTS "Public can read line items"/);
  });

  it('publishes receipt identifiers and not OCR text or coordinates', () => {
    expect(migration).toMatch(/ADD TABLE public\.receipts \(id, user_id\)/);
    expect(migration).toMatch(/ADD TABLE public\.line_items \(id, receipt_id\)/);
    expect(migration).not.toMatch(/raw_ocr_text/);
    expect(migration).not.toMatch(/location_lat/);
    expect(migration).toMatch(/ADD TABLE public\.posts/);
    expect(migration).toMatch(/ADD TABLE public\.users/);
    expect(migration).toMatch(/ALTER TABLE public\.users REPLICA IDENTITY FULL/);
    expect(migration).not.toMatch(/ALTER TABLE public\.receipts REPLICA IDENTITY FULL/);
    expect(migration).not.toMatch(/ALTER TABLE public\.line_items REPLICA IDENTITY FULL/);
    expect(migration).toMatch(/duplicate_object/);
  });
});