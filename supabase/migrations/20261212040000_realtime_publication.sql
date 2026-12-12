/*
  Publish the tables the app listens to beyond leaderboard user updates
  and badge inserts.

  receipts and line_items: scan history and an open receipt stay current
  across devices.
  posts: the home community feed.
  users and user_badges: included so a fresh project matches the channels
  the leaderboard and profile already subscribe to.

  Replica identity full lets DELETE events still match a user or receipt
  filter. Adding a table that is already in the publication is ignored.
*/

DO $$
DECLARE
  target TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;

  FOREACH target IN ARRAY ARRAY['users', 'user_badges', 'receipts', 'line_items', 'posts']
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', target);
    EXCEPTION
      WHEN duplicate_object THEN
        NULL;
    END;

    EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', target);
  END LOOP;
END $$;
