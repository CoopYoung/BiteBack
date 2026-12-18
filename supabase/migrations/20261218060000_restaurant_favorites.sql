/*
  A diner can save a restaurant and open it again from the profile.

  The key is the trimmed, lowercased name with spaces collapsed, the same
  key reviews use. The client cannot choose a different key. One row per
  diner per restaurant. Deleting the account removes the rows.
*/

CREATE TABLE IF NOT EXISTS public.restaurant_favorites (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  restaurant_key TEXT NOT NULL,
  restaurant_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, restaurant_key)
);

ALTER TABLE public.restaurant_favorites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own restaurant favorites"
  ON public.restaurant_favorites FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own restaurant favorites"
  ON public.restaurant_favorites FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own restaurant favorites"
  ON public.restaurant_favorites FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.normalize_restaurant_favorite()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.restaurant_name := TRIM(REGEXP_REPLACE(COALESCE(NEW.restaurant_name, ''), '\s+', ' ', 'g'));
  NEW.restaurant_key := LOWER(NEW.restaurant_name);
  IF NEW.restaurant_key = '' THEN
    RAISE EXCEPTION 'Restaurant name is required';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_restaurant_favorite ON public.restaurant_favorites;
CREATE TRIGGER normalize_restaurant_favorite
  BEFORE INSERT OR UPDATE ON public.restaurant_favorites
  FOR EACH ROW
  EXECUTE FUNCTION public.normalize_restaurant_favorite();

REVOKE ALL ON FUNCTION public.normalize_restaurant_favorite() FROM PUBLIC;
