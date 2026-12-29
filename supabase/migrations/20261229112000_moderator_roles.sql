/*
  Moderator role and review-queue RPCs.

  user_roles is writable only by the service role. A diner cannot grant
  themselves moderator, matching the premium lock. is_moderator() is the
  UI gate. Every moderator RPC still checks the role in SQL and raises
  permission denied for anyone else.

  Assign a moderator on hosted Supabase (replace the uuid, do not commit
  a real user id):

    INSERT INTO public.user_roles (user_id, role)
    VALUES ('00000000-0000-0000-0000-000000000000', 'moderator')
    ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role;
*/

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('moderator')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can read own role"
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.user_roles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;

CREATE OR REPLACE FUNCTION public.is_moderator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = auth.uid()
      AND role = 'moderator'
  );
$$;

REVOKE ALL ON FUNCTION public.is_moderator() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_moderator() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.require_moderator()
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_moderator() THEN
    RAISE EXCEPTION 'permission denied' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.require_moderator() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.list_open_content_reports(
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  target_type text,
  target_id uuid,
  report_count integer,
  reasons text[],
  latest_at timestamptz,
  hidden boolean,
  preview text,
  author_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  PERFORM public.require_moderator();

  RETURN QUERY
  SELECT
    grouped.target_type,
    grouped.target_id,
    grouped.report_count,
    grouped.reasons,
    grouped.latest_at,
    grouped.hidden,
    grouped.preview,
    grouped.author_id
  FROM (
    SELECT
      r.target_type,
      r.target_id,
      COUNT(*)::integer AS report_count,
      ARRAY_AGG(DISTINCT r.reason ORDER BY r.reason) AS reasons,
      MAX(r.created_at) AS latest_at,
      CASE r.target_type
        WHEN 'post' THEN (SELECT p.hidden_at IS NOT NULL FROM public.posts p WHERE p.id = r.target_id)
        WHEN 'comment' THEN (SELECT c.hidden_at IS NOT NULL FROM public.post_comments c WHERE c.id = r.target_id)
        WHEN 'review' THEN (SELECT v.hidden_at IS NOT NULL FROM public.restaurant_reviews v WHERE v.id = r.target_id)
        WHEN 'user' THEN (SELECT u.hidden_at IS NOT NULL FROM public.users u WHERE u.id = r.target_id)
        ELSE false
      END AS hidden,
      CASE r.target_type
        WHEN 'post' THEN (SELECT COALESCE(p.caption, 'Shared a score') FROM public.posts p WHERE p.id = r.target_id)
        WHEN 'comment' THEN (SELECT c.body FROM public.post_comments c WHERE c.id = r.target_id)
        WHEN 'review' THEN (SELECT COALESCE(NULLIF(v.body, ''), v.restaurant_name) FROM public.restaurant_reviews v WHERE v.id = r.target_id)
        WHEN 'user' THEN (SELECT COALESCE(NULLIF(u.display_name, ''), u.username) FROM public.users u WHERE u.id = r.target_id)
        ELSE NULL
      END AS preview,
      public.content_target_owner(r.target_type, r.target_id) AS author_id
    FROM public.content_reports r
    WHERE r.status = 'open'
    GROUP BY r.target_type, r.target_id
  ) grouped
  ORDER BY grouped.latest_at DESC, grouped.target_id DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.list_open_content_reports(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_open_content_reports(integer, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hide_content_target(
  p_target_type text,
  p_target_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_moderator();
  IF public.content_target_owner(p_target_type, p_target_id) IS NULL THEN
    RAISE EXCEPTION 'Report target not found';
  END IF;
  PERFORM public.set_content_hidden(p_target_type, p_target_id, true);
END;
$$;

REVOKE ALL ON FUNCTION public.hide_content_target(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.hide_content_target(text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.unhide_content_target(
  p_target_type text,
  p_target_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_moderator();
  IF public.content_target_owner(p_target_type, p_target_id) IS NULL THEN
    RAISE EXCEPTION 'Report target not found';
  END IF;
  PERFORM public.set_content_hidden(p_target_type, p_target_id, false);
END;
$$;

REVOKE ALL ON FUNCTION public.unhide_content_target(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unhide_content_target(text, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_content_reports(
  p_target_type text,
  p_target_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.require_moderator();
  IF p_status IS DISTINCT FROM 'actioned' AND p_status IS DISTINCT FROM 'dismissed' THEN
    RAISE EXCEPTION 'invalid report status';
  END IF;

  UPDATE public.content_reports
  SET
    status = p_status,
    reviewed_by = auth.uid(),
    reviewed_at = now()
  WHERE target_type = p_target_type
    AND target_id = p_target_id
    AND status = 'open';

  IF p_status = 'actioned' THEN
    PERFORM public.set_content_hidden(p_target_type, p_target_id, true);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.review_content_reports(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_content_reports(text, uuid, text) TO authenticated, service_role;
