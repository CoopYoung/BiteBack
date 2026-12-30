import { clipText, DISPLAY_NAME_MAX, USERNAME_MAX } from '@/lib/textLimits';

export interface AuthProfileSeed {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

function metadataName(metadata: Record<string, unknown> | null | undefined): string | null {
  if (!metadata) return null;
  for (const key of ['full_name', 'name', 'display_name']) {
    const value = metadata[key];
    if (typeof value === 'string' && value.trim()) {
      return clipText(value, DISPLAY_NAME_MAX);
    }
  }
  return null;
}

/** Apple Hide My Email relay domain. Its local part is a random relay id. */
const APPLE_RELAY_DOMAIN = 'privaterelay.appleid.com';

export function isAppleRelayEmail(email: string | null | undefined): boolean {
  const domain = email?.split('@')[1]?.trim().toLowerCase() ?? '';
  return domain === APPLE_RELAY_DOMAIN;
}

export function usernameFromAuthUser(user: AuthProfileSeed): string {
  // Do not publish the relay id as the public handle.
  if (isAppleRelayEmail(user.email)) {
    const suffix = user.id.replace(/-/g, '').slice(0, 8) || 'user';
    return clipText(`diner_${suffix}`, USERNAME_MAX);
  }
  const fromEmail = user.email?.split('@')[0]?.trim() ?? '';
  const clipped = clipText(fromEmail || 'user', USERNAME_MAX);
  return clipped || 'user';
}

export function displayNameFromAuthUser(user: AuthProfileSeed, username: string): string {
  return metadataName(user.user_metadata) || username;
}

export function usernameWithSuffix(username: string, userId: string): string {
  const suffix = userId.replace(/-/g, '').slice(0, 8) || 'user';
  const base = clipText(username, Math.max(1, USERNAME_MAX - suffix.length - 1)) || 'user';
  return clipText(`${base}_${suffix}`, USERNAME_MAX);
}

export function isEmptyDisplayName(displayName: string | null | undefined, username: string): boolean {
  const trimmed = displayName?.trim() ?? '';
  return !trimmed || trimmed === username;
}
