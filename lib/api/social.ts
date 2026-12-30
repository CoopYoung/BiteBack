import { supabase } from '@/lib/supabase';
import {
  demoCreatePost,
  demoCreatePostComment,
  demoDeleteOwnPost,
  demoDeletePostComment,
  demoDinerPosts,
  demoDinerProfile,
  demoFollowCounts,
  demoGetNotificationPreferences,
  demoMarkAllNotificationsRead,
  demoMarkNotificationsRead,
  demoNotifications,
  demoSetNotificationPreferences,
  demoSetPushPreferences,
  demoUnreadNotificationCount,
  demoFollowing,
  demoMyPostLikes,
  demoPostComments,
  demoRecentPosts,
  demoSetFollow,
  demoSetPostLike,
  isDemoMode,
} from '@/lib/demo';
import { commentBody } from '@/lib/comments';
import { CAPTION_MAX } from '@/lib/textLimits';
import { asNumber } from '@/lib/utils';
import {
  AppNotification,
  DinerProfile,
  FollowCounts,
  NotificationKind,
  NotificationPreferences,
  Post,
  PostComment,
} from '@/types';
import { defaultNotificationPreferences } from '@/lib/notifications';
import { withOfflineCache } from '@/lib/api/cache';
import { runRead } from '@/lib/api/read';
import { applyNewestPage, pageLimit, type TimeIdCursor } from '@/lib/paging';

type PostRow = Post & {
  author?: { display_name?: string | null } | { display_name?: string | null }[] | null;
};

function attachAuthor(row: PostRow): Post {
  const joined = Array.isArray(row.author) ? row.author[0] : row.author;
  const name = typeof joined?.display_name === 'string' ? joined.display_name.trim() : '';
  const { author: _author, ...post } = row;
  if (!name) return post;
  return { ...post, author_name: name };
}

/**
 * Publish a score so share-count badges can be awarded.
 */
export async function createPost(
  userId: string,
  params: { receiptId?: string; caption: string; imageUrl?: string }
): Promise<Post> {
  const caption = params.caption.trim().slice(0, CAPTION_MAX);
  if (isDemoMode()) return demoCreatePost(userId, { ...params, caption });
  try {
    const { data, error } = await supabase
      .from('posts')
      .insert({
        user_id: userId,
        receipt_id: params.receiptId ?? null,
        caption,
        image_url: params.imageUrl ?? null,
      })
      .select()
      .single();

    if (error) throw error;
    return data as Post;
  } catch (error) {
    throw new Error(
      `Failed to create post: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Recent community posts. Pass authorIds to keep a following feed.
 * An empty author list is an empty feed. Falls back to the AsyncStorage cache.
 */
export async function fetchRecentPosts(
  limit: number = 20,
  options?: { authorIds?: string[]; cursor?: TimeIdCursor | null }
): Promise<Post[]> {
  const authors = options?.authorIds;
  const cursor = options?.cursor ?? null;
  const size = pageLimit(limit, 20, 50);
  if (isDemoMode()) return demoRecentPosts(size, authors, cursor);
  if (authors && authors.length === 0) return [];
  const cursorKey = cursor ? `${cursor.createdAt}:${cursor.id}` : 'start';
  const cacheKey = authors
    ? `cache:posts:${size}:following:${[...authors].sort().join(',')}:${cursorKey}`
    : `cache:posts:${size}:${cursorKey}`;
  const load = async () => {
    const selected = supabase.from('posts').select(POST_SELECT);
    const filtered = authors ? selected.in('user_id', authors) : selected;
    const { data, error } = await applyNewestPage(filtered, size, cursor);
    if (error) throw error;
    return ((data ?? []) as PostRow[]).map(attachAuthor);
  };
  if (cursor) {
    try {
      return await runRead(load);
    } catch (error) {
      throw new Error(
        `Failed to fetch posts: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return withOfflineCache(cacheKey, load, 'Failed to fetch posts');
}

/** User ids the diner follows. */
export async function fetchFollowing(userId: string): Promise<string[]> {
  if (isDemoMode()) return demoFollowing(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('user_follows')
        .select('following_id')
        .eq('follower_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return (data ?? []).map((row) => String((row as { following_id: string }).following_id));
  } catch (error) {
    throw new Error(
      `Failed to fetch follows: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Follow or unfollow a diner. Following yourself is rejected. A second follow is a no-op. */
export async function setFollow(userId: string, targetId: string, following: boolean): Promise<void> {
  if (userId === targetId) throw new Error('Failed to update follow: cannot follow yourself');
  if (isDemoMode()) {
    demoSetFollow(userId, targetId, following);
    return;
  }
  try {
    if (following) {
      const { error } = await supabase.from('user_follows').insert({
        follower_id: userId,
        following_id: targetId,
      });
      const duplicate = (error as { code?: string } | null)?.code === '23505';
      if (error && !duplicate) throw error;
      return;
    }
    const { error } = await supabase
      .from('user_follows')
      .delete()
      .eq('follower_id', userId)
      .eq('following_id', targetId);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update follow: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Post ids the signed-in diner has liked. */
export async function fetchMyPostLikes(userId: string): Promise<string[]> {
  if (isDemoMode()) return demoMyPostLikes(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('post_likes')
        .select('post_id')
        .eq('user_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return (data ?? []).map((row) => String((row as { post_id: string }).post_id));
  } catch (error) {
    throw new Error(
      `Failed to fetch likes: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Remove the signed-in diner's post. Comments and likes go with it. */
export async function deleteOwnPost(userId: string, postId: string): Promise<void> {
  if (isDemoMode()) {
    demoDeleteOwnPost(userId, postId);
    return;
  }
  try {
    const { data, error } = await supabase
      .from('posts')
      .delete()
      .eq('id', postId)
      .eq('user_id', userId)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('post not found');
  } catch (error) {
    throw new Error(
      `Failed to delete post: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Like or unlike a community post. A second like is a no-op.
 * The posts.likes_count column is updated by the database.
 */
export async function setPostLike(userId: string, postId: string, liked: boolean): Promise<void> {
  if (isDemoMode()) {
    demoSetPostLike(userId, postId, liked);
    return;
  }
  try {
    if (liked) {
      const { error } = await supabase.from('post_likes').insert({
        user_id: userId,
        post_id: postId,
      });
      const duplicate = (error as { code?: string } | null)?.code === '23505';
      if (error && !duplicate) throw error;
      return;
    }
    const { error } = await supabase
      .from('post_likes')
      .delete()
      .eq('user_id', userId)
      .eq('post_id', postId);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update like: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Comments on one community post, oldest first. */
export async function fetchPostComments(postId: string): Promise<PostComment[]> {
  if (isDemoMode()) return demoPostComments(postId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('post_comments')
        .select('id, post_id, user_id, body, display_name, created_at, hidden_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true })
        .limit(30);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return (data ?? []) as PostComment[];
  } catch (error) {
    throw new Error(
      `Failed to fetch comments: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Add a comment. The database stores the author's current display name
 * and recounts posts.comments_count.
 */
export async function createPostComment(
  userId: string,
  postId: string,
  body: string
): Promise<PostComment> {
  const text = commentBody(body);
  if (!text) throw new Error('Failed to create comment: comment body required');
  if (isDemoMode()) return demoCreatePostComment(userId, postId, text);
  try {
    const { data, error } = await supabase
      .from('post_comments')
      .insert({ user_id: userId, post_id: postId, body: text })
      .select('id, post_id, user_id, body, display_name, created_at, hidden_at')
      .single();
    if (error) throw error;
    return data as PostComment;
  } catch (error) {
    throw new Error(
      `Failed to create comment: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Remove the signed-in diner's comment. */
export async function deleteOwnPostComment(userId: string, commentId: string): Promise<void> {
  if (isDemoMode()) {
    demoDeletePostComment(userId, commentId);
    return;
  }
  try {
    const { error } = await supabase
      .from('post_comments')
      .delete()
      .eq('id', commentId)
      .eq('user_id', userId);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to delete comment: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

const POST_SELECT =
  'id, user_id, receipt_id, caption, image_url, calories_per_dollar, likes_count, comments_count, created_at, hidden_at, verdict, restaurant_key, city_key, restaurant_name, city, updated_at, author:users!posts_user_id_fkey(display_name)';

/** Public diner card. Does not load diet, bio, or premium. */
export async function fetchDinerProfile(userId: string): Promise<DinerProfile> {
  if (isDemoMode()) return demoDinerProfile(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase
        .from('users')
        .select('id, display_name, city, best_value_score, total_scans, hidden_at')
        .eq('id', userId)
        .maybeSingle();
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    if (!data) throw new Error('diner not found');
    const row = data as {
      id: string;
      display_name: string | null;
      city: string | null;
      best_value_score: number | string | null;
      total_scans: number | string | null;
      hidden_at: string | null;
    };
    return {
      id: row.id,
      display_name: row.display_name?.trim() || 'Diner',
      city: row.city,
      best_value_score: asNumber(row.best_value_score),
      total_scans: asNumber(row.total_scans),
      hidden_at: row.hidden_at,
    };
  } catch (error) {
    throw new Error(
      `Failed to fetch diner: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Follower and following counts for one diner. */
export async function fetchFollowCounts(userId: string): Promise<FollowCounts> {
  if (isDemoMode()) return demoFollowCounts(userId);
  try {
    const followers = await runRead(async () => {
      const result = await supabase
        .from('user_follows')
        .select('follower_id', { count: 'exact', head: true })
        .eq('following_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    const following = await runRead(async () => {
      const result = await supabase
        .from('user_follows')
        .select('following_id', { count: 'exact', head: true })
        .eq('follower_id', userId);
      if (result.error) throw result.error;
      return result;
    });
    return {
      followers: followers.count ?? 0,
      following: following.count ?? 0,
    };
  } catch (error) {
    throw new Error(
      `Failed to fetch follows: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Shared scores from one diner. Receipts stay private. */
export async function fetchDinerPosts(
  userId: string,
  limit: number = 20,
  cursor?: TimeIdCursor | null,
): Promise<Post[]> {
  const size = pageLimit(limit, 20, 50);
  if (isDemoMode()) return demoDinerPosts(userId, size, cursor);
  try {
    const { data, error } = await runRead(async () => {
      const selected = supabase.from('posts').select(POST_SELECT).eq('user_id', userId);
      const result = await applyNewestPage(selected, size, cursor);
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as PostRow[]).map(attachAuthor);
  } catch (error) {
    throw new Error(
      `Failed to fetch diner posts: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

type NotificationRow = {
  id: string;
  user_id: string;
  actor_id: string | null;
  kind: NotificationKind;
  post_id: string | null;
  created_at: string;
  read_at: string | null;
  restaurant_name?: string | null;
  city?: string | null;
  item_name?: string | null;
  actor_name?: string | null;
  post_hidden?: boolean | null;
  post_missing?: boolean | null;
  receipt_id?: string | null;
  body?: string | null;
  target_type?: AppNotification['target_type'];
  target_id?: string | null;
  reason?: AppNotification['reason'];
};

function asNotification(row: NotificationRow): AppNotification {
  const name = typeof row.actor_name === 'string' ? row.actor_name.trim() : '';
  const restaurant = typeof row.restaurant_name === 'string' ? row.restaurant_name.trim() : '';
  const city = typeof row.city === 'string' ? row.city.trim() : '';
  const item = typeof row.item_name === 'string' ? row.item_name.trim() : '';
  return {
    id: row.id,
    user_id: row.user_id,
    actor_id: row.actor_id,
    kind: row.kind,
    post_id: row.post_id,
    created_at: row.created_at,
    read_at: row.read_at,
    actor_name: name || (row.actor_id ? 'A diner' : 'BiteBack'),
    restaurant_name: restaurant || null,
    city: city || null,
    item_name: item || null,
    receipt_id: row.receipt_id ?? null,
    post_hidden: Boolean(row.post_hidden),
    post_missing: Boolean(row.post_missing),
    body: row.body ?? null,
    target_type: row.target_type ?? null,
    target_id: row.target_id ?? null,
    reason: row.reason ?? null,
  };
}

function asPreferences(userId: string, value: unknown): NotificationPreferences {
  const fallback = defaultNotificationPreferences(userId);
  if (!value || typeof value !== 'object') return fallback;
  const row = value as Partial<NotificationPreferences>;
  return {
    user_id: typeof row.user_id === 'string' ? row.user_id : userId,
    likes: row.likes !== false,
    comments: row.comments !== false,
    follows: row.follows !== false,
    go_verdicts: row.go_verdicts !== false,
    bitter_trends: row.bitter_trends !== false,
    budget_reminders: row.budget_reminders !== false,
    saved_changes: row.saved_changes !== false,
    push_likes: row.push_likes === true,
    push_comments: row.push_comments === true,
    push_follows: row.push_follows === true,
    push_go_verdicts: row.push_go_verdicts !== false,
    push_bitter_trends: row.push_bitter_trends === true,
    push_budget_reminders: row.push_budget_reminders === true,
    push_saved_changes: row.push_saved_changes !== false,
    quiet_hours_enabled: row.quiet_hours_enabled !== false,
    quiet_hours_start: typeof row.quiet_hours_start === 'string' ? row.quiet_hours_start : fallback.quiet_hours_start,
    quiet_hours_end: typeof row.quiet_hours_end === 'string' ? row.quiet_hours_end : fallback.quiet_hours_end,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : fallback.updated_at,
  };
}

/** Notifications for the signed-in diner, newest first. */
export async function fetchNotifications(
  userId: string,
  limit: number = 30,
  cursor?: TimeIdCursor | null,
): Promise<AppNotification[]> {
  const size = pageLimit(limit, 30, 50);
  if (isDemoMode()) return demoNotifications(userId, size, cursor);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('list_my_notifications', {
        p_limit: size,
        p_cursor_created_at: cursor?.createdAt ?? null,
        p_cursor_id: cursor?.id ?? null,
      });
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return ((data ?? []) as NotificationRow[]).map(asNotification);
  } catch (error) {
    throw new Error(
      `Failed to fetch notifications: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** How many notifications are still unread. */
export async function fetchUnreadNotificationCount(userId: string): Promise<number> {
  if (isDemoMode()) return demoUnreadNotificationCount(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('unread_notification_count');
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return typeof data === 'number' ? data : Number(data) || 0;
  } catch (error) {
    throw new Error(
      `Failed to fetch notifications: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Mark the given unread notifications as read. Other unread rows stay unread. */
export async function markNotificationsRead(userId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  if (isDemoMode()) {
    demoMarkNotificationsRead(userId, ids);
    return;
  }
  try {
    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', userId)
      .in('id', ids)
      .is('read_at', null);
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update notifications: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Mark every unread notification for the signed-in diner as read. */
export async function markAllNotificationsRead(userId: string): Promise<void> {
  if (isDemoMode()) {
    demoMarkAllNotificationsRead(userId);
    return;
  }
  try {
    const { error } = await supabase.rpc('mark_all_notifications_read');
    if (error) throw error;
  } catch (error) {
    throw new Error(
      `Failed to update notifications: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Category toggles for the signed-in diner. Missing rows use the defaults. */
export async function fetchNotificationPreferences(userId: string): Promise<NotificationPreferences> {
  if (isDemoMode()) return demoGetNotificationPreferences(userId);
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('get_my_notification_preferences');
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    return asPreferences(userId, data);
  } catch (error) {
    throw new Error(
      `Failed to fetch notification settings: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

type InAppPreferencePatch = Pick<
  NotificationPreferences,
  'likes' | 'comments' | 'follows' | 'go_verdicts' | 'bitter_trends' | 'budget_reminders' | 'saved_changes'
>;

type PushPreferencePatch = Pick<
  NotificationPreferences,
  | 'push_likes'
  | 'push_comments'
  | 'push_follows'
  | 'push_go_verdicts'
  | 'push_bitter_trends'
  | 'push_budget_reminders'
  | 'push_saved_changes'
  | 'quiet_hours_enabled'
>;

/** Save category toggles. Moderation and account-security notices stay on. */
export async function setNotificationPreferences(
  userId: string,
  prefs: InAppPreferencePatch,
): Promise<NotificationPreferences> {
  if (isDemoMode()) return demoSetNotificationPreferences(userId, prefs);
  try {
    const { data, error } = await supabase.rpc('set_my_notification_preferences', {
      p_likes: prefs.likes,
      p_comments: prefs.comments,
      p_follows: prefs.follows,
      p_go_verdicts: prefs.go_verdicts,
      p_bitter_trends: prefs.bitter_trends,
      p_budget_reminders: prefs.budget_reminders,
      p_saved_changes: prefs.saved_changes,
    });
    if (error) throw error;
    return asPreferences(userId, data);
  } catch (error) {
    throw new Error(
      `Failed to save notification settings: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/** Save push toggles and quiet hours. In-app category toggles stay unchanged. */
export async function setPushPreferences(
  userId: string,
  prefs: PushPreferencePatch,
): Promise<NotificationPreferences> {
  if (isDemoMode()) return demoSetPushPreferences(userId, prefs);
  try {
    const { data, error } = await supabase.rpc('set_my_push_preferences', {
      p_push_likes: prefs.push_likes,
      p_push_comments: prefs.push_comments,
      p_push_follows: prefs.push_follows,
      p_push_go_verdicts: prefs.push_go_verdicts,
      p_push_bitter_trends: prefs.push_bitter_trends,
      p_push_budget_reminders: prefs.push_budget_reminders,
      p_push_saved_changes: prefs.push_saved_changes,
      p_quiet_hours_enabled: prefs.quiet_hours_enabled,
    });
    if (error) throw error;
    return asPreferences(userId, data);
  } catch (error) {
    throw new Error(
      `Failed to save notification settings: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
