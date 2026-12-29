/*
  Hide private profile columns from other diners.

  Row policies still let a signed-in diner read public profile rows, which
  the feed, diner page, comments, follows, and notification actor names
  need. Column grants now limit SELECT to public fields. bio,
  dietary_preferences, and is_premium stay off that list.

  The owner loads the full row through get_own_profile(), which returns
  only auth.uid()'s profile. Realtime still publishes only users.id.
*/

REVOKE SELECT ON TABLE public.users FROM anon, authenticated;

GRANT SELECT (
  id,
  username,
  display_name,
  avatar_url,
  city,
  total_scans,
  best_value_score,
  leaderboard_rank,
  created_at,
  updated_at
) ON TABLE public.users TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_own_profile()
RETURNS public.users
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  profile public.users;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO profile
  FROM public.users
  WHERE id = auth.uid();

  RETURN profile;
END;
$$;

REVOKE ALL ON FUNCTION public.get_own_profile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_own_profile() TO authenticated;
