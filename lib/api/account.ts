import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import { demoDeleteAccount, demoExport, demoMarkOnboarded, demoUpdateProfile, isDemoMode } from '@/lib/demo';
import { deviceTimeZone } from '@/lib/localDay';
import { CITY_MAX, DISPLAY_NAME_MAX, requireBoundedText } from '@/lib/textLimits';
import { normalizeCountryCode } from '@/lib/countries';
import { removeUserReceiptImages } from '@/lib/receiptImageStore';
import {
  AppNotification,
  LineItem,
  NotificationPreferences,
  Post,
  PostComment,
  Receipt,
  User,
  UserDataExport,
  UserFollow,
} from '@/types';
import { defaultNotificationPreferences } from '@/lib/notifications';

/** Full profile for the signed-in diner, including private columns. */
export async function fetchOwnProfile(): Promise<User | null> {
  if (isDemoMode()) return null;
  try {
    const { data, error } = await runRead(async () => {
      const result = await supabase.rpc('get_own_profile');
      if (result.error) throw result.error;
      return result;
    });
    if (error) throw error;
    if (!data || typeof data !== 'object' || !('id' in data) || !(data as { id?: unknown }).id) {
      return null;
    }
    return data as User;
  } catch (error) {
    throw new Error(
      `Failed to fetch profile: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Store the device IANA zone when it differs from the saved profile.
 * A failed write leaves the previous zone in place so sign-in still succeeds.
 */
export async function syncOwnTimeZone(profile: User): Promise<User> {
  if (isDemoMode()) return profile;
  const zone = deviceTimeZone();
  if (!zone || profile.time_zone === zone) return profile;
  try {
    const { error } = await supabase.from('users').update({ time_zone: zone }).eq('id', profile.id);
    if (error) throw error;
    return { ...profile, time_zone: zone };
  } catch {
    return profile;
  }
}

/** Stamp first-run onboarding complete for the signed-in diner. */
export async function markOnboarded(expectedUserId?: string): Promise<string> {
  if (isDemoMode()) return demoMarkOnboarded();
  try {
    if (expectedUserId) {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (sessionData.session?.user.id !== expectedUserId) {
        throw new Error('signed-in diner changed');
      }
    }
    const { data, error } = await supabase.rpc('mark_onboarded');
    if (error) throw error;
    if (typeof data !== 'string' || !data) {
      throw new Error('onboarded_at missing');
    }
    return data;
  } catch (error) {
    throw new Error(
      `Failed to save onboarding: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

/**
 * Update a user's profile fields (display_name, city, dietary preferences).
 */
export async function updateUserProfile(
  userId: string,
  updates: {
    display_name?: string;
    city?: string;
    country?: string | null;
    dietary_preferences?: User['dietary_preferences'];
  }
): Promise<User> {
  if (updates.country !== undefined && updates.country != null && updates.country !== '') {
    if (!normalizeCountryCode(updates.country)) {
      throw new Error('Failed to update profile: country must be a two-letter code');
    }
  }
  const bounded = {
    ...updates,
    ...(updates.display_name !== undefined
      ? {
          display_name: requireBoundedText(
            updates.display_name,
            DISPLAY_NAME_MAX,
            'Failed to update profile: display name required',
            'Failed to update profile: display name is too long',
          ),
        }
      : {}),
    ...(updates.city !== undefined
      ? { city: updates.city.trim().slice(0, CITY_MAX) }
      : {}),
    ...(updates.country !== undefined
      ? { country: normalizeCountryCode(updates.country) }
      : {}),
  };
  if (isDemoMode()) return demoUpdateProfile(userId, bounded);
  try {
    const { error } = await supabase.from('users').update(bounded).eq('id', userId);
    if (error) throw error;
    const profile = await fetchOwnProfile();
    if (!profile) throw new Error('profile not found');
    return profile;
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
    return await runRead(() => exportUserDataOnce(userId));
  } catch (error) {
    throw new Error(
      `Failed to export user data: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

async function exportUserDataOnce(userId: string): Promise<UserDataExport> {
    const user = await fetchOwnProfile();
    if (!user || user.id !== userId) throw new Error('profile not found');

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
      .select('id, post_id, user_id, body, display_name, created_at, hidden_at')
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
        'id, user_id, actor_id, kind, post_id, created_at, read_at, restaurant_name, city, body, target_type, target_id, reason, actor:users!notifications_actor_id_fkey(display_name)'
      )
      .eq('user_id', userId);
    if (notificationError) throw notificationError;

    const { data: preferenceRow, error: preferenceError } = await supabase
      .from('notification_preferences')
      .select('user_id, likes, comments, follows, go_verdicts, bitter_trends, budget_reminders, updated_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (preferenceError) throw preferenceError;

    const { data: favorites, error: favoriteError } = await supabase
      .from('restaurant_favorites')
      .select('restaurant_key, restaurant_name, created_at')
      .eq('user_id', userId);
    if (favoriteError) throw favoriteError;

    const { data: reports, error: reportError } = await supabase
      .from('content_reports')
      .select(
        'id, reporter_id, target_type, target_id, reason, note, status, reviewed_by, reviewed_at, created_at',
      )
      .eq('reporter_id', userId);
    if (reportError) throw reportError;

    const { data: blocks, error: blockError } = await supabase
      .from('user_blocks')
      .select('blocked_id, created_at')
      .eq('blocker_id', userId);
    if (blockError) throw blockError;

    const { data: mealRatings, error: ratingError } = await supabase
      .from('meal_ratings')
      .select(
        'id, receipt_id, line_item_id, taste, quality, portion, would_order_again, note, created_at, updated_at',
      )
      .eq('user_id', userId);
    if (ratingError) throw ratingError;

    const { data: budgetRow, error: budgetError } = await supabase
      .from('user_budgets')
      .select('monthly_amount')
      .eq('user_id', userId)
      .maybeSingle();
    if (budgetError) throw budgetError;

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
        return { ...row, actor_name: name || (row.actor_id ? 'A diner' : 'BiteBack') };
      }),
      notification_preferences:
        preferenceRow && typeof preferenceRow === 'object'
          ? (preferenceRow as NotificationPreferences)
          : defaultNotificationPreferences(userId),
      restaurant_favorites: (favorites ?? []) as UserDataExport['restaurant_favorites'],
      content_reports: (reports ?? []) as UserDataExport['content_reports'],
      user_blocks: (blocks ?? []) as UserDataExport['user_blocks'],
      meal_ratings: (mealRatings ?? []) as UserDataExport['meal_ratings'],
      monthly_budget:
        budgetRow && typeof budgetRow === 'object' && 'monthly_amount' in budgetRow
          ? Number((budgetRow as { monthly_amount: number | string }).monthly_amount)
          : null,
    };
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
