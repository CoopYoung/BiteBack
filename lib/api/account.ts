import { supabase } from '@/lib/supabase';
import { runRead } from '@/lib/api/read';
import { demoDeleteAccount, demoExport, demoMarkOnboarded, demoUpdateProfile, isDemoMode } from '@/lib/demo';
import { deviceTimeZone } from '@/lib/localDay';
import { CITY_MAX, DISPLAY_NAME_MAX, requireBoundedText } from '@/lib/textLimits';
import { assertAllowedUserText } from '@/lib/contentFilter';
import { normalizeCountryCode } from '@/lib/countries';
import { removeUserReceiptImages } from '@/lib/receiptImageStore';
import { defaultNotificationPreferences } from '@/lib/notifications';
import {
  AppNotification,
  ContentAppeal,
  ItemTagVote,
  LineItem,
  NotificationPreferences,
  Post,
  PostComment,
  Receipt,
  RestaurantReview,
  User,
  UserDataExport,
  UserFollow,
} from '@/types';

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
  if (bounded.display_name) assertAllowedUserText(bounded.display_name);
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

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function parseExportPayload(data: unknown, userId: string): UserDataExport {
  const row = asRecord(data);
  const user = asRecord(row?.user);
  if (!row || !user || user.id !== userId) {
    throw new Error('profile not found');
  }

  const prefs = asRecord(row.notification_preferences);
  const budget = row.monthly_budget;

  return {
    exported_at: typeof row.exported_at === 'string' ? row.exported_at : new Date().toISOString(),
    user: user as unknown as User,
    receipts: asArray<Receipt>(row.receipts),
    line_items: asArray<LineItem>(row.line_items),
    earned_badges: asArray<UserDataExport['earned_badges'][number]>(row.earned_badges),
    posts: asArray<Post>(row.posts),
    post_likes: asArray<UserDataExport['post_likes'][number]>(row.post_likes),
    post_comments: asArray<PostComment>(row.post_comments),
    user_follows: asArray<UserFollow>(row.user_follows),
    notifications: asArray<AppNotification>(row.notifications).map((note) => ({
      ...note,
      actor_name:
        typeof note.actor_name === 'string' && note.actor_name.trim()
          ? note.actor_name
          : note.actor_id
            ? 'A diner'
            : 'BiteBack',
    })),
    notification_preferences: prefs
      ? (prefs as unknown as NotificationPreferences)
      : defaultNotificationPreferences(userId),
    restaurant_favorites: asArray<UserDataExport['restaurant_favorites'][number]>(
      row.restaurant_favorites,
    ),
    dish_favorites: asArray<UserDataExport['dish_favorites'][number]>(row.dish_favorites),
    saved_item_watch: asArray<UserDataExport['saved_item_watch'][number]>(row.saved_item_watch),
    content_reports: asArray<UserDataExport['content_reports'][number]>(row.content_reports),
    user_blocks: asArray<UserDataExport['user_blocks'][number]>(row.user_blocks),
    meal_ratings: asArray<UserDataExport['meal_ratings'][number]>(row.meal_ratings),
    monthly_budget: budget == null || budget === '' ? null : Number(budget),
    reviews: asArray<RestaurantReview>(row.reviews),
    tag_votes: asArray<ItemTagVote>(row.tag_votes),
    content_appeals: asArray<ContentAppeal>(row.content_appeals),
    moderation_notices: asArray<UserDataExport['moderation_notices'][number]>(row.moderation_notices),
  };
}

/**
 * JSON export of the signed-in user's rows for a GDPR/CCPA request.
 * The database RPC returns only the caller's data and rate-limits the call.
 */
export async function exportUserData(userId: string): Promise<UserDataExport> {
  if (isDemoMode()) return demoExport(userId);
  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (sessionData.session?.user.id !== userId) {
      throw new Error('profile not found');
    }
    const { data, error } = await supabase.rpc('export_my_data');
    if (error) throw error;
    return parseExportPayload(data, userId);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
          ? error.message
          : String(error);
    throw new Error(`Failed to export user data: ${message}`);
  }
}

export type SignInMethod = 'email' | 'google' | 'apple';

function asSignInMethod(value: string): SignInMethod | null {
  if (value === 'email' || value === 'google' || value === 'apple') return value;
  return null;
}

/** Linked sign-in providers for the current session. */
export async function fetchLinkedSignInMethods(): Promise<SignInMethod[]> {
  if (isDemoMode()) return ['email'];
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) throw error;
    const methods = new Set<SignInMethod>();
    for (const identity of data.user?.identities ?? []) {
      const method = asSignInMethod(identity.provider);
      if (method) methods.add(method);
    }
    if (methods.size === 0 && data.user?.email) methods.add('email');
    return [...methods];
  } catch (error) {
    throw new Error(
      `Failed to load sign-in methods: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Exchange a native Apple authorization code for a stored refresh token.
 * Missing Apple secrets skip storage so sign-in still succeeds.
 */
export async function storeAppleAuthorization(authorizationCode: string): Promise<void> {
  if (isDemoMode()) return;
  const code = authorizationCode.trim();
  if (!code) return;
  const { error } = await supabase.functions.invoke('apple-auth', {
    body: { action: 'store', authorizationCode: code },
  });
  if (error) throw new Error(error.message);
}

async function revokeAppleAuthorization(): Promise<void> {
  await supabase.functions.invoke('apple-auth', {
    body: { action: 'revoke' },
  });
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
    // #91 stops deletion if photos cannot be removed, so Apple revoke waits
    // until that step succeeds.
    await removeUserReceiptImages();
    // Apple asks apps to revoke Sign in with Apple tokens on deletion.
    // Revoke only after receipt photos are gone, and before the auth user
    // (and the stored Apple token) is removed. A missing function or secret
    // must not block deleting the account.
    await revokeAppleAuthorization().catch(() => undefined);
    const { error } = await supabase.rpc('delete_own_account');
    if (error) throw new Error(error.message);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
          ? error.message
          : String(error);
    throw new Error(`Failed to delete account: ${message}`);
  }
}
