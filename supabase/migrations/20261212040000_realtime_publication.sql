/*
  Publish the tables the app listens to beyond leaderboard user updates
  and badge inserts.

  Home listens to this user's receipts and to posts. Profile listens to
  the users row. An open receipt listens to that receipt and its line items.

  Receipts and line items previously had anon SELECT policies with
  USING (true) ("Public can read receipts for leaderboards" and
  "Public can read line items"). The leaderboard reads users, and the
  community feed reads posts. Those blanket policies are what would let
  the public anon key subscribe to every diner's row. They are removed.
  Authenticated owners keep their existing SELECT policies.

  The publication for receipts and line_items lists only the columns a
  subscriber needs to notice a change. OCR text, the image path, and
  coordinates are not published. users, user_badges, and posts stay
  world-readable as before; that is not a new leak.

  Replica identity full lets DELETE events still match a user or receipt
  filter. Adding a table that is already in the publication is ignored.
*/

DROP POLICY IF EXISTS "Public can read receipts for leaderboards" ON receipts;
DROP POLICY IF EXISTS "Public can read line items" ON line_items;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RETURN;
  END IF;

  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.users;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.user_badges;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.posts;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  -- Identifiers only. The screen refetches through RLS after the event.
  -- Replica identity stays the primary key. FULL would require every column
  -- to be in this list, and a shorter list makes UPDATE and DELETE fail.
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.receipts (id, user_id);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.line_items (id, receipt_id);
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;

  ALTER TABLE public.users REPLICA IDENTITY FULL;
  ALTER TABLE public.user_badges REPLICA IDENTITY FULL;
  ALTER TABLE public.posts REPLICA IDENTITY FULL;
END $$;
