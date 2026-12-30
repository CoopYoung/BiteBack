/*
  Create a public.users row when Supabase Auth inserts auth.users.

  Email signup still inserts from the client. A duplicate id is ignored.
  OAuth users get a username from the email local part, a display name
  from provider metadata when present, and a unique username suffix on
  collision. time_zone stays null until the client writes the device zone.

  apple_refresh_tokens stores a Sign in with Apple refresh token for
  account-deletion revoke. Clients cannot read or write the table.
*/

CREATE TABLE IF NOT EXISTS public.apple_refresh_tokens (
  user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  refresh_token text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT apple_refresh_tokens_token_len CHECK (char_length(refresh_token) BETWEEN 1 AND 4096)
);

ALTER TABLE public.apple_refresh_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.apple_refresh_tokens FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.oauth_username_from_email(p_email text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  local_part text;
BEGIN
  local_part := NULLIF(btrim(split_part(COALESCE(p_email, ''), '@', 1)), '');
  IF local_part IS NULL THEN
    local_part := 'user';
  END IF;
  RETURN left(local_part, 64);
END;
$$;

CREATE OR REPLACE FUNCTION public.oauth_display_name_from_meta(p_meta jsonb, p_username text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  candidate text;
BEGIN
  candidate := NULLIF(btrim(COALESCE(p_meta->>'full_name', p_meta->>'name', p_meta->>'display_name', '')), '');
  IF candidate IS NULL THEN
    RETURN p_username;
  END IF;
  RETURN left(candidate, 64);
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  chosen_username text;
  chosen_display text;
  suffix text;
  display_blocked boolean := false;
BEGIN
  suffix := substr(replace(NEW.id::text, '-', ''), 1, 8);

  -- Hide My Email relay ids should not become the public handle.
  IF lower(split_part(COALESCE(NEW.email, ''), '@', 2)) = 'privaterelay.appleid.com' THEN
    chosen_username := 'diner_' || suffix;
  ELSE
    chosen_username := public.oauth_username_from_email(NEW.email);
  END IF;
  chosen_display := public.oauth_display_name_from_meta(NEW.raw_user_meta_data, chosen_username);
  -- A provider display name can fail the objectionable-text check that runs
  -- BEFORE INSERT on users.display_name. Fall back to a neutral handle so the
  -- auth signup still gets a profile. The check is optional because it ships
  -- in a separate migration.
  IF to_regprocedure('public.contains_objectionable_text(text)') IS NOT NULL THEN
    EXECUTE 'SELECT public.contains_objectionable_text($1) OR public.contains_objectionable_text($2)'
      INTO display_blocked
      USING chosen_display, chosen_username;
    IF display_blocked THEN
      chosen_username := 'diner_' || suffix;
      chosen_display := chosen_username;
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.users WHERE username = chosen_username AND id <> NEW.id) THEN
    chosen_username := left(chosen_username, 55) || '_' || suffix;
  END IF;

  BEGIN
    INSERT INTO public.users (id, username, display_name)
    VALUES (NEW.id, chosen_username, chosen_display)
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    INSERT INTO public.users (id, username, display_name)
    VALUES (NEW.id, left(chosen_username, 55) || '_' || suffix, chosen_display)
    ON CONFLICT (id) DO NOTHING;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

REVOKE ALL ON FUNCTION public.oauth_username_from_email(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oauth_display_name_from_meta(jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oauth_username_from_email(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.oauth_display_name_from_meta(jsonb, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.handle_new_auth_user() TO service_role;
