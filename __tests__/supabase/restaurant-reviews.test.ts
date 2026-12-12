import { readFileSync } from 'fs';
import { join } from 'path';

const migration = readFileSync(
  join(__dirname, '../../supabase/migrations/20261212020000_restaurant_reviews.sql'),
  'utf8'
);

describe('restaurant reviews migration', () => {
  it('keeps one review per user and restaurant and lets anyone read it', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS restaurant_reviews/);
    expect(migration).toMatch(/UNIQUE \(user_id, restaurant_key\)/);
    expect(migration).toMatch(/rating BETWEEN 1 AND 5/);
    expect(migration).toMatch(/char_length\(body\) <= 500/);
    expect(migration).toMatch(/Anyone can read restaurant reviews/);
    expect(migration).toMatch(/Users can insert own restaurant reviews/);
    expect(migration).toMatch(/Users can update own restaurant reviews/);
    expect(migration).toMatch(/Users can delete own restaurant reviews/);
    expect(migration).toMatch(/auth\.uid\(\) = user_id/);
  });

  it('normalizes the restaurant key before write and pins search_path', () => {
    expect(migration).toMatch(/LOWER\(REGEXP_REPLACE\(NEW\.restaurant_name, '\\s\+', ' ', 'g'\)\)/);
    expect(migration).toMatch(/SET search_path = public/);
    expect(migration).toMatch(/REFERENCES users\(id\) ON DELETE CASCADE/);
  });

  it('copies the author name from users and rejects someone else\'s receipt', () => {
    expect(migration).toMatch(/FROM users/);
    expect(migration).toMatch(/NEW\.display_name := COALESCE\(author_name, ''\)/);
    expect(migration).toMatch(/Receipt does not belong to you/);
    expect(migration).toMatch(/receipts\.user_id = auth\.uid\(\)/);
  });
});
