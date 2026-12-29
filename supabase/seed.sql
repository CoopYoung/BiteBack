-- Local seed data. Loaded by `supabase db reset` after migrations.
-- These rows are public profiles and receipts only. They are not auth users,
-- so they show up on leaderboards without a password. Sign-in coverage creates
-- its own auth users. Credentials are never real production secrets.

INSERT INTO public.users (id, username, display_name, city, country)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'ada_austin', 'Ada Austin', 'Austin', 'US'),
  ('22222222-2222-4222-8222-222222222222', 'nia_nyc', 'Nia New York', 'New York', 'US');

INSERT INTO public.receipts (
  id,
  user_id,
  restaurant_name,
  location_city,
  country,
  location_lat,
  location_lng,
  subtotal,
  tax,
  total,
  total_calories,
  calories_per_dollar,
  value_score
) VALUES
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    '11111111-1111-4111-8111-111111111111',
    'Taco Stand',
    'Austin',
    'US',
    30.26720000,
    -97.74310000,
    8.00,
    0.66,
    10.00,
    2000,
    200.00,
    200
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    '22222222-2222-4222-8222-222222222222',
    'Salad Bar',
    'New York',
    'US',
    40.75800000,
    -73.98550000,
    12.00,
    1.00,
    15.00,
    450,
    30.00,
    30
  );

INSERT INTO public.line_items (receipt_id, item_name, price, quantity, calories)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Chicken Taco', 3.50, 2, 400),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'Rice', 2.00, 1, 250);
