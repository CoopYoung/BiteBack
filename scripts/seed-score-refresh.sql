-- Reproducible score-refresh seed. Not loaded by supabase db reset.
-- Usage:
--   psql "$DB_URL" -v receipts=30000 -f scripts/seed-score-refresh.sql
-- Defaults: 30000 receipts, 400 diners, 2 line items each, ~25% meal ratings,
-- and saved restaurants/dishes so alert generation has work.

\if :{?receipts}
\else
\set receipts 30000
\endif

SET session_replication_role = replica;

DELETE FROM public.meal_ratings
WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
DELETE FROM public.line_items
WHERE receipt_id IN (
  SELECT id FROM public.receipts
  WHERE user_id::text LIKE '00000000-0000-4000-8000-%'
);
DELETE FROM public.receipts
WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
DELETE FROM public.restaurant_favorites
WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
DELETE FROM public.dish_favorites
WHERE user_id::text LIKE '00000000-0000-4000-8000-%';
DELETE FROM public.users
WHERE username LIKE 'bench_%'
   OR id::text LIKE '00000000-0000-4000-8000-%';

INSERT INTO public.users (id, username, display_name, city, country, created_at)
SELECT
  ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
  'bench_' || g,
  'Bench ' || g,
  (ARRAY['Austin','Dallas','Houston','Chicago','New York','Seattle','Denver','Miami','Boston','Phoenix'])[1 + (g % 10)],
  'US',
  now() - ((10 + (g % 40)) || ' days')::interval
FROM generate_series(1, 400) AS g;

INSERT INTO public.receipts (
  id, user_id, restaurant_name, location_city, country,
  subtotal, tax, total, total_calories, calories_per_dollar, value_score,
  created_at, score_backed
)
SELECT
  gen_random_uuid(),
  ('00000000-0000-4000-8000-' || lpad((1 + (g % 400))::text, 12, '0'))::uuid,
  'Restaurant ' || (g % 250),
  (ARRAY['Austin','Dallas','Houston','Chicago','New York','Seattle','Denver','Miami','Boston','Phoenix'])[1 + (g % 10)],
  'US',
  10 + (g % 15),
  1,
  12 + (g % 15),
  400 + (g % 1600),
  (400 + (g % 1600))::numeric / (12 + (g % 15)),
  50,
  now() - ((g % 60) || ' days')::interval,
  (g % 3 = 0)
FROM generate_series(1, :receipts) AS g;

INSERT INTO public.line_items (receipt_id, item_name, price, quantity, calories)
SELECT
  r.id,
  'Dish ' || ((row_number() OVER (ORDER BY r.id) + n) % 3000),
  4 + (n * 2),
  1,
  200 + (n * 150)
FROM public.receipts r
CROSS JOIN generate_series(1, 2) AS n
WHERE r.user_id IN (SELECT id FROM public.users WHERE username LIKE 'bench_%');

INSERT INTO public.meal_ratings (
  user_id, receipt_id, restaurant_key, city_key, taste, quality, portion, would_order_again
)
SELECT
  r.user_id, r.id, r.restaurant_key, r.city_key,
  1 + (abs(hashtext(r.id::text)) % 5),
  1 + (abs(hashtext(r.id::text || 'q')) % 5),
  1 + (abs(hashtext(r.id::text || 'p')) % 5),
  (abs(hashtext(r.id::text)) % 2 = 0)
FROM public.receipts r
WHERE r.user_id IN (SELECT id FROM public.users WHERE username LIKE 'bench_%')
  AND abs(hashtext(r.id::text)) % 4 = 0;

INSERT INTO public.restaurant_favorites (user_id, restaurant_key, restaurant_name)
SELECT u.id, 'restaurant ' || (g % 50), 'Restaurant ' || (g % 50)
FROM public.users u
JOIN generate_series(1, 8) AS g ON true
WHERE u.username LIKE 'bench_%'
ON CONFLICT DO NOTHING;

INSERT INTO public.dish_favorites (
  user_id, city_key, restaurant_key, item_key, item_name, restaurant_name, city
)
SELECT
  u.id,
  lower(u.city),
  'restaurant ' || (g % 40),
  'dish ' || (g % 80),
  'Dish ' || (g % 80),
  'Restaurant ' || (g % 40),
  u.city
FROM public.users u
JOIN generate_series(1, 8) AS g ON true
WHERE u.username LIKE 'bench_%'
ON CONFLICT DO NOTHING;

SET session_replication_role = origin;

ANALYZE public.users;
ANALYZE public.receipts;
ANALYZE public.line_items;
ANALYZE public.meal_ratings;

SELECT
  (SELECT count(*) FROM public.users WHERE username LIKE 'bench_%') AS users,
  (SELECT count(*) FROM public.receipts WHERE user_id IN (
    SELECT id FROM public.users WHERE username LIKE 'bench_%'
  )) AS receipts,
  (SELECT count(*) FROM public.line_items) AS line_items,
  (SELECT count(*) FROM public.meal_ratings) AS ratings,
  (SELECT count(*) FROM public.restaurant_favorites) AS restaurant_favorites,
  (SELECT count(*) FROM public.dish_favorites) AS dish_favorites;
