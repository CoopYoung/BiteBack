/*
  Include push tokens and push preferences in the personal data export.
  Other diners still appear only as a public id and display name.
*/

CREATE OR REPLACE FUNCTION public.export_my_data()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  diner uuid;
  recent integer;
  account_email text;
  profile jsonb;
  prefs public.notification_preferences;
  budget numeric;
BEGIN
  diner := auth.uid();
  IF diner IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  PERFORM pg_advisory_xact_lock(872314, hashtext(diner::text));

  DELETE FROM public.data_export_events
  WHERE user_id = diner
    AND created_at < now() - interval '2 days';

  SELECT count(*) INTO recent
  FROM public.data_export_events
  WHERE user_id = diner
    AND created_at >= now() - interval '24 hours';

  IF recent >= public.data_export_daily_cap() THEN
    RAISE EXCEPTION 'Too many exports. Try again later.';
  END IF;

  SELECT jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'display_name', u.display_name,
    'avatar_url', u.avatar_url,
    'bio', u.bio,
    'city', u.city,
    'country', u.country,
    'dietary_preferences', u.dietary_preferences,
    'total_scans', u.total_scans,
    'best_value_score', u.best_value_score,
    'leaderboard_rank', u.leaderboard_rank,
    'is_premium', u.is_premium,
    'hidden_at', u.hidden_at,
    'time_zone', u.time_zone,
    'onboarded_at', u.onboarded_at,
    'created_at', u.created_at,
    'updated_at', u.updated_at
  )
  INTO profile
  FROM public.users u
  WHERE u.id = diner;

  IF profile IS NULL THEN
    RAISE EXCEPTION 'profile not found';
  END IF;

  SELECT au.email INTO account_email
  FROM auth.users au
  WHERE au.id = diner;

  IF account_email IS NOT NULL THEN
    profile := profile || jsonb_build_object('email', account_email);
  END IF;

  SELECT * INTO prefs
  FROM public.notification_preferences
  WHERE user_id = diner;

  IF NOT FOUND THEN
    prefs := public.default_notification_preferences(diner);
  END IF;

  SELECT b.monthly_amount INTO budget
  FROM public.user_budgets b
  WHERE b.user_id = diner;

  INSERT INTO public.data_export_events (user_id) VALUES (diner);

  RETURN jsonb_build_object(
    'exported_at', now(),
    'user', profile,
    'receipts', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC, r.id DESC)
      FROM public.receipts r
      WHERE r.user_id = diner
    ), '[]'::jsonb),
    'line_items', COALESCE((
      SELECT jsonb_agg(to_jsonb(li) ORDER BY li.created_at, li.id)
      FROM public.line_items li
      JOIN public.receipts r ON r.id = li.receipt_id
      WHERE r.user_id = diner
    ), '[]'::jsonb),
    'earned_badges', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('badge_id', ub.badge_id, 'earned_at', ub.earned_at)
        ORDER BY ub.earned_at, ub.badge_id
      )
      FROM public.user_badges ub
      WHERE ub.user_id = diner
    ), '[]'::jsonb),
    'meal_ratings', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', mr.id,
          'receipt_id', mr.receipt_id,
          'line_item_id', mr.line_item_id,
          'taste', mr.taste,
          'quality', mr.quality,
          'portion', mr.portion,
          'would_order_again', mr.would_order_again,
          'note', mr.note,
          'score_excluded', mr.score_excluded,
          'created_at', mr.created_at,
          'updated_at', mr.updated_at
        )
        ORDER BY mr.created_at, mr.id
      )
      FROM public.meal_ratings mr
      WHERE mr.user_id = diner
    ), '[]'::jsonb),
    'reviews', COALESCE((
      SELECT jsonb_agg(to_jsonb(rv) ORDER BY rv.created_at DESC, rv.id DESC)
      FROM public.restaurant_reviews rv
      WHERE rv.user_id = diner
    ), '[]'::jsonb),
    'restaurant_favorites', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'restaurant_key', f.restaurant_key,
          'restaurant_name', f.restaurant_name,
          'created_at', f.created_at
        )
        ORDER BY f.created_at DESC
      )
      FROM public.restaurant_favorites f
      WHERE f.user_id = diner
    ), '[]'::jsonb),
    'dish_favorites', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'city_key', f.city_key,
          'restaurant_key', f.restaurant_key,
          'item_key', f.item_key,
          'item_name', f.item_name,
          'restaurant_name', f.restaurant_name,
          'city', f.city,
          'created_at', f.created_at
        )
        ORDER BY f.created_at DESC
      )
      FROM public.dish_favorites f
      WHERE f.user_id = diner
    ), '[]'::jsonb),
    'saved_item_watch', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'item_kind', w.item_kind,
          'restaurant_key', w.restaurant_key,
          'city_key', w.city_key,
          'item_key', w.item_key,
          'last_band', w.last_band,
          'last_price', w.last_price,
          'last_alert_at', w.last_alert_at,
          'updated_at', w.updated_at
        )
        ORDER BY w.updated_at DESC
      )
      FROM public.saved_item_watch w
      WHERE w.user_id = diner
    ), '[]'::jsonb),
    'tag_votes', COALESCE((
      SELECT jsonb_agg(to_jsonb(v) ORDER BY v.created_at, v.id)
      FROM public.item_tag_votes v
      WHERE v.user_id = diner
    ), '[]'::jsonb),
    'posts', COALESCE((
      SELECT jsonb_agg(to_jsonb(p) ORDER BY p.created_at DESC, p.id DESC)
      FROM public.posts p
      WHERE p.user_id = diner
    ), '[]'::jsonb),
    'post_comments', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'post_id', c.post_id,
          'user_id', c.user_id,
          'body', c.body,
          'display_name', c.display_name,
          'created_at', c.created_at,
          'hidden_at', c.hidden_at
        )
        ORDER BY c.created_at, c.id
      )
      FROM public.post_comments c
      WHERE c.user_id = diner
    ), '[]'::jsonb),
    'post_likes', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('post_id', l.post_id, 'created_at', l.created_at)
        ORDER BY l.created_at, l.post_id
      )
      FROM public.post_likes l
      WHERE l.user_id = diner
    ), '[]'::jsonb),
    'user_follows', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'following_id', fl.following_id,
          'created_at', fl.created_at,
          'following_display_name', public.export_public_diner(fl.following_id) ->> 'display_name'
        )
        ORDER BY fl.created_at, fl.following_id
      )
      FROM public.user_follows fl
      WHERE fl.follower_id = diner
    ), '[]'::jsonb),
    'notifications', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', n.id,
          'user_id', n.user_id,
          'actor_id', n.actor_id,
          'kind', n.kind,
          'post_id', n.post_id,
          'created_at', n.created_at,
          'read_at', n.read_at,
          'restaurant_name', n.restaurant_name,
          'city', n.city,
          'item_name', n.item_name,
          'body', n.body,
          'target_type', n.target_type,
          'target_id', n.target_id,
          'reason', n.reason,
          'actor_name', CASE
            WHEN n.actor_id IS NULL THEN 'BiteBack'
            WHEN public.is_user_hidden(n.actor_id) THEN 'A diner'
            ELSE COALESCE(
              NULLIF(btrim(public.export_public_diner(n.actor_id) ->> 'display_name'), ''),
              'A diner'
            )
          END
        )
        ORDER BY n.created_at DESC, n.id DESC
      )
      FROM public.notifications n
      WHERE n.user_id = diner
        AND (
          n.kind IN (
            'moderation',
            'account_security',
            'content_hidden',
            'content_unhidden',
            'appeal_upheld',
            'appeal_restored'
          )
          OR public.notification_visible_to_owner(n.actor_id, diner)
        )
    ), '[]'::jsonb),
    'notification_preferences', jsonb_build_object(
      'user_id', prefs.user_id,
      'likes', prefs.likes,
      'comments', prefs.comments,
      'follows', prefs.follows,
      'go_verdicts', prefs.go_verdicts,
      'bitter_trends', prefs.bitter_trends,
      'budget_reminders', prefs.budget_reminders,
      'saved_changes', prefs.saved_changes,
      'push_likes', prefs.push_likes,
      'push_comments', prefs.push_comments,
      'push_follows', prefs.push_follows,
      'push_go_verdicts', prefs.push_go_verdicts,
      'push_bitter_trends', prefs.push_bitter_trends,
      'push_budget_reminders', prefs.push_budget_reminders,
      'push_saved_changes', prefs.push_saved_changes,
      'quiet_hours_enabled', prefs.quiet_hours_enabled,
      'quiet_hours_start', prefs.quiet_hours_start,
      'quiet_hours_end', prefs.quiet_hours_end,
      'updated_at', prefs.updated_at
    ),
    'push_tokens', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'token', t.token,
          'platform', t.platform,
          'last_seen', t.last_seen,
          'enabled', t.enabled,
          'created_at', t.created_at
        )
        ORDER BY t.last_seen DESC, t.id DESC
      )
      FROM public.push_tokens t
      WHERE t.user_id = diner
    ), '[]'::jsonb),
    'monthly_budget', budget,
    'moderation_notices', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', n.id,
          'kind', n.kind,
          'body', n.body,
          'target_type', n.target_type,
          'target_id', n.target_id,
          'reason', n.reason,
          'created_at', n.created_at,
          'read_at', n.read_at
        )
        ORDER BY n.created_at DESC, n.id DESC
      )
      FROM public.notifications n
      WHERE n.user_id = diner
        AND n.kind IN (
          'content_hidden',
          'content_unhidden',
          'appeal_upheld',
          'appeal_restored',
          'moderation'
        )
    ), '[]'::jsonb),
    'content_appeals', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', a.id,
          'author_id', a.author_id,
          'target_type', a.target_type,
          'target_id', a.target_id,
          'reason', a.reason,
          'status', a.status,
          'decision_note', a.decision_note,
          'decided_by', a.decided_by,
          'decided_at', a.decided_at,
          'created_at', a.created_at
        )
        ORDER BY a.created_at DESC, a.id DESC
      )
      FROM public.content_appeals a
      WHERE a.author_id = diner
    ), '[]'::jsonb),
    'content_reports', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', cr.id,
          'reporter_id', cr.reporter_id,
          'target_type', cr.target_type,
          'target_id', cr.target_id,
          'reason', cr.reason,
          'note', cr.note,
          'status', cr.status,
          'reviewed_by', cr.reviewed_by,
          'reviewed_at', cr.reviewed_at,
          'created_at', cr.created_at
        )
        ORDER BY cr.created_at DESC, cr.id DESC
      )
      FROM public.content_reports cr
      WHERE cr.reporter_id = diner
    ), '[]'::jsonb),
    'user_blocks', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'blocked_id', bl.blocked_id,
          'created_at', bl.created_at,
          'blocked_display_name', public.export_public_diner(bl.blocked_id) ->> 'display_name'
        )
        ORDER BY bl.created_at, bl.blocked_id
      )
      FROM public.user_blocks bl
      WHERE bl.blocker_id = diner
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.export_my_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.export_my_data() TO authenticated, service_role;
