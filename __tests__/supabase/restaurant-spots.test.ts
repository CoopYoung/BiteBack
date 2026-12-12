import { readFileSync } from 'node:fs';
import path from 'node:path';

const migration = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261212210000_restaurant_spots.sql'),
  'utf8'
);

describe('restaurant spots migration', () => {
  it('exposes aggregate scores without receipt secrets', () => {
    expect(migration).toMatch(/SECURITY DEFINER/);
    expect(migration).toMatch(/SET search_path = public, pg_temp/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.list_restaurant_spots\(\) TO anon, authenticated/);
    expect(migration).not.toMatch(/image_url/);
    expect(migration).not.toMatch(/raw_ocr_text/);
    expect(migration).not.toMatch(/user_id/);
    expect(migration).not.toMatch(/ADD COLUMN/);
  });
});
