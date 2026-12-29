import { supabase } from '@/lib/supabase';
import { demoDeleteAccount, demoExport, demoUpdateProfile, isDemoMode } from '@/lib/demo';
import { removeUserReceiptImages } from '@/lib/receiptImageStore';
import {
  AppNotification,
  LineItem,
  Post,
  PostComment,
  Receipt,
  User,
  UserDataExport,
  UserFollow,
} from '@/types';

/**
 * Update a user's profile fields (display_name, city, dietary preferences).
 */
export async function updateUserProfile(
  userId: string,
  updates: { display_name?: string; city?: string; dietary_preferences?: User['dietary_preferences'] }
): Promise<User> {
  if (isDemoMode()) return demoUpdateProfile(userId, updates);
  try {
    const { data, error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', userId)
      .select()
      .single();

    if (error) throw error;
    return data as User;
  } catch (error) {
    throw new Error(
      `Failed to update profile: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * JSON export of the signed-in user's rows for a GDPR/CCPA request.
 */
export async function exportUserData(userId: string): Promise<UserDataExport> {
  if (isDemoMode()) return demoExport(userId);
  try {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single();
    if (userError) throw userError;

    const { data: receipts, error: receiptError } = await supabase
      .from('receipts')
      .select('*')
      .eq('user_id', userId);
    if (receiptError) throw receiptError;

    const receiptRows = (receipts ?? []) as Receipt[];
    let lineItems: LineItem[] = [];
    if (receiptRows.length > 0) {
      const { data, error } = await supabase
        .from('line_items')
        .select('*')
        .in(
          'receipt_id',
          receiptRows.map((receipt) => receipt.id)
        );
      if (error) throw error;
      lineItems = (data ?? []) as LineItem[];
    }

    const { data: earnedBadges, error: badgeError } = await supabase
      .from('user_badges')
      .select('badge_id, earned_at')
      .eq('user_id', userId);
    if (badgeError) throw badgeError;

    const { data: posts, error: postError } = await supabase
      .from('posts')
      .select('*')
      .eq('user_id', userId);
    if (postError) throw postError;

    const { data: postLikes, error: likeError } = await supabase
      .from('post_likes')
      .select('post_id')
      .eq('user_id', userId);
    if (likeError) throw likeError;

    const { data: postComments, error: commentError } = await supabase
      .from('post_comments')
      .select('id, post_id, user_id, body, display_name, created_at')
      .eq('user_id', userId);
    if (commentError) throw commentError;

    const { data: follows, error: followError } = await supabase
      .from('user_follows')
      .select('following_id, created_at')
      .eq('follower_id', userId);
    if (followError) throw followError;

    const { data: notifications, error: notificationError } = await supabase
      .from('notifications')
      .select(
        'id, user_id, actor_id, kind, post_id, created_at, read_at, actor:users!notifications_actor_id_fkey(display_name)'
      )
      .eq('user_id', userId);
    if (notificationError) throw notificationError;

    const { data: favorites, error: favoriteError } = await supabase
      .from('restaurant_favorites')
      .select('restaurant_key, restaurant_name, created_at')
      .eq('user_id', userId);
    if (favoriteError) throw favoriteError;

    return {
      exported_at: new Date().toISOString(),
      user: user as User,
      receipts: receiptRows,
      line_items: lineItems,
      earned_badges: (earnedBadges ?? []) as UserDataExport['earned_badges'],
      posts: (posts ?? []) as Post[],
      post_likes: (postLikes ?? []) as UserDataExport['post_likes'],
      post_comments: (postComments ?? []) as PostComment[],
      user_follows: (follows ?? []) as UserFollow[],
      notifications: (
        (notifications ?? []) as Array<
          Omit<AppNotification, 'actor_name'> & {
            actor?: { display_name?: string | null } | { display_name?: string | null }[] | null;
          }
        >
      ).map((note) => {
        const joined = Array.isArray(note.actor) ? note.actor[0] : note.actor;
        const name = typeof joined?.display_name === 'string' ? joined.display_name.trim() : '';
        const { actor: _actor, ...row } = note;
        return { ...row, actor_name: name || 'A diner' };
      }),
      restaurant_favorites: (favorites ?? []) as UserDataExport['restaurant_favorites'],
    };
  } catch (error) {
    throw new Error(
      `Failed to export user data: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Permanently delete the signed-in account.
 * Requires the delete_own_account database function.
 */
export async function deleteOwnAccount(): Promise<void> {
  if (isDemoMode()) {
    demoDeleteAccount();
    return;
  }
  try {
    // Storage rejects SQL deletes. Remove the files through the API first.
    // A storage failure must not block deleting the account itself.
    await removeUserReceiptImages().catch(() => undefined);
    const { error } = await supabase.rpc('delete_own_account');
    if (error) throw new Error(error.message);
  } catch (error) {
    throw new Error(
      `Failed to delete account: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
