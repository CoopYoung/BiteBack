/*
  Idempotent receipt saves for the offline scan queue.

  Each queued save carries a client-generated UUID. The same diner cannot
  insert two receipts with that id. A retried insert that hits the unique
  constraint returns the existing row. Null client_request_id values stay
  allowed so receipts saved before this column, and ordinary online saves
  that omit it, are unchanged.

  RLS on receipts is unchanged: a diner can read and write only their own
  rows. The unique key is (user_id, client_request_id), so two diners may
  reuse the same client UUID without colliding.
*/

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS client_request_id uuid;

CREATE UNIQUE INDEX IF NOT EXISTS receipts_user_id_client_request_id_uidx
  ON public.receipts (user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;
