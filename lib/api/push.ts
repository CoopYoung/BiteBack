import { supabase } from '@/lib/supabase';
import { isDemoMode } from '@/lib/demo';
import {
  getPushPermissionState,
  hasAskedPushPermission,
  markAskedPushPermission,
  pushSupport,
  readExpoPushToken,
  readStoredPushToken,
  requestPushPermission,
  setAppBadgeCount,
  writeStoredPushToken,
  type PushPermissionState,
} from '@/lib/push';

function devicePlatform(): 'ios' | 'android' | null {
  try {
    const os = (require('react-native') as typeof import('react-native')).Platform.OS;
    if (os === 'ios' || os === 'android') return os;
  } catch {
    return null;
  }
  return null;
}

export async function fetchPushPermissionState(): Promise<PushPermissionState> {
  return getPushPermissionState(isDemoMode());
}

export async function registerPushToken(userId: string): Promise<string | null> {
  if (!userId || isDemoMode() || !pushSupport(false).supported) return null;
  const platform = devicePlatform();
  if (!platform) return null;
  const permission = await getPushPermissionState(false);
  if (permission !== 'granted') return null;
  const token = await readExpoPushToken(false);
  if (!token) return null;
  try {
    const { error } = await supabase.rpc('register_push_token', {
      p_token: token,
      p_platform: platform,
    });
    if (error) throw error;
    await writeStoredPushToken(token);
    return token;
  } catch (error) {
    throw new Error(
      `Failed to register push token: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function unregisterPushToken(): Promise<void> {
  const stored = await readStoredPushToken();
  await writeStoredPushToken(null);
  if (isDemoMode()) return;
  try {
    if (stored) {
      const { error } = await supabase.rpc('unregister_push_token', { p_token: stored });
      if (error) throw error;
      return;
    }
    const { error } = await supabase.rpc('unregister_my_push_tokens');
    if (error) throw error;
  } catch {
    // Sign-out and account deletion must continue if token cleanup fails.
  }
}

export async function enablePushNotifications(userId: string): Promise<PushPermissionState> {
  await markAskedPushPermission(userId);
  const state = await requestPushPermission(isDemoMode());
  if (state === 'granted') {
    await registerPushToken(userId);
  }
  return state;
}

/** Ask once after the first saved restaurant or dish. Never runs on first launch. */
export async function maybeAskPushAfterSave(userId: string): Promise<void> {
  if (!userId || isDemoMode() || !pushSupport(false).supported) return;
  if (await hasAskedPushPermission(userId)) {
    await registerPushToken(userId).catch(() => undefined);
    return;
  }
  const current = await getPushPermissionState(false);
  if (current === 'granted') {
    await markAskedPushPermission(userId);
    await registerPushToken(userId).catch(() => undefined);
    return;
  }
  if (current === 'denied' || current === 'unavailable') {
    await markAskedPushPermission(userId);
    return;
  }
  await enablePushNotifications(userId);
}

export async function syncPushBadge(count: number): Promise<void> {
  await setAppBadgeCount(count, isDemoMode());
}

export async function refreshPushRegistration(userId: string, token?: string): Promise<void> {
  if (!userId || isDemoMode() || !pushSupport(false).supported) return;
  const platform = devicePlatform();
  if (!platform) return;
  const next = token?.trim() || (await readExpoPushToken(false));
  if (!next) return;
  const previous = await readStoredPushToken();
  try {
    if (previous && previous !== next) {
      await supabase.rpc('unregister_push_token', { p_token: previous });
    }
    const { error } = await supabase.rpc('register_push_token', {
      p_token: next,
      p_platform: platform,
    });
    if (error) throw error;
    await writeStoredPushToken(next);
  } catch {
    // A later foreground refresh can retry.
  }
}
