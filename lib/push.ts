import AsyncStorage from '@react-native-async-storage/async-storage';
import type { NotificationKind } from '@/types';

function platformOs(): string {
  try {
    return (require('react-native') as typeof import('react-native')).Platform.OS;
  } catch {
    return 'web';
  }
}

function appOwnership(): string | null {
  try {
    return (require('expo-constants') as typeof import('expo-constants')).default.appOwnership ?? null;
  } catch {
    return null;
  }
}

function easProjectId(): string | undefined {
  try {
    const Constants = (require('expo-constants') as typeof import('expo-constants')).default;
    return (
      Constants.easConfig?.projectId ??
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId
    );
  } catch {
    return undefined;
  }
}

export type PushPermissionState = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export interface PushSupport {
  supported: boolean;
  reason: 'web' | 'expo-go-android' | 'demo' | null;
}

export interface PushOpenTarget {
  notificationId: string | null;
  kind: NotificationKind | string;
  restaurantName: string | null;
  city: string | null;
  itemName: string | null;
  postId: string | null;
  actorId: string | null;
  targetType: string | null;
  targetId: string | null;
}

const TOKEN_KEY = 'push:device-token';
const ASKED_KEY_PREFIX = 'push:asked:';

type NotificationsModule = typeof import('expo-notifications');

function loadNotifications(): NotificationsModule | null {
  if (platformOs() === 'web') return null;
  try {
    return require('expo-notifications') as NotificationsModule;
  } catch {
    return null;
  }
}

export function pushSupport(demo = false): PushSupport {
  if (demo) return { supported: false, reason: 'demo' };
  if (platformOs() === 'web') return { supported: false, reason: 'web' };
  const expoGo = appOwnership() === 'expo';
  if (expoGo && platformOs() === 'android') {
    return { supported: false, reason: 'expo-go-android' };
  }
  return { supported: true, reason: null };
}

export function pushUnavailableCopy(reason: PushSupport['reason']): string {
  if (reason === 'web') return 'Push is not available in the browser. In-app alerts still work.';
  if (reason === 'demo') return 'Demo mode keeps alerts in the app. Push stays off.';
  if (reason === 'expo-go-android') {
    return 'Expo Go on Android cannot receive remote push. Use a development build to enable it.';
  }
  return 'Push is not available on this device.';
}

export async function readStoredPushToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function writeStoredPushToken(token: string | null): Promise<void> {
  try {
    if (!token) {
      await AsyncStorage.removeItem(TOKEN_KEY);
      return;
    }
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Token storage is best-effort. Registration can run again later.
  }
}

export async function hasAskedPushPermission(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(`${ASKED_KEY_PREFIX}${userId}`)) === '1';
  } catch {
    return false;
  }
}

export async function markAskedPushPermission(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(`${ASKED_KEY_PREFIX}${userId}`, '1');
  } catch {
    // Asking again later is acceptable if storage fails.
  }
}

export async function getPushPermissionState(demo = false): Promise<PushPermissionState> {
  if (!pushSupport(demo).supported) return 'unavailable';
  const Notifications = loadNotifications();
  if (!Notifications) return 'unavailable';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted || current.status === 'granted') return 'granted';
    if (current.status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'unavailable';
  }
}

export async function requestPushPermission(demo = false): Promise<PushPermissionState> {
  if (!pushSupport(demo).supported) return 'unavailable';
  const Notifications = loadNotifications();
  if (!Notifications) return 'unavailable';
  try {
    const current = await Notifications.requestPermissionsAsync();
    if (current.granted || current.status === 'granted') return 'granted';
    if (current.status === 'denied') return 'denied';
    return 'undetermined';
  } catch {
    return 'unavailable';
  }
}

export async function openSystemNotificationSettings(): Promise<void> {
  try {
    const Linking = require('expo-linking') as typeof import('expo-linking');
    await Linking.openSettings();
  } catch {
    // Settings may be unavailable in tests or on web.
  }
}

export async function readExpoPushToken(demo = false): Promise<string | null> {
  if (!pushSupport(demo).supported) return null;
  const Notifications = loadNotifications();
  if (!Notifications) return null;
  try {
    const projectId = easProjectId();
    const result = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();
    return typeof result.data === 'string' && result.data.trim() ? result.data.trim() : null;
  } catch {
    return null;
  }
}

export async function setAppBadgeCount(count: number, demo = false): Promise<void> {
  if (!pushSupport(demo).supported) return;
  const Notifications = loadNotifications();
  if (!Notifications?.setBadgeCountAsync) return;
  try {
    await Notifications.setBadgeCountAsync(Math.max(0, Math.floor(count)));
  } catch {
    // Badge updates must not break the inbox.
  }
}

export function parsePushOpenTarget(data: unknown): PushOpenTarget | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  const kind = typeof row.kind === 'string' ? row.kind : '';
  if (!kind) return null;
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() ? value.trim() : null;
  return {
    notificationId: text(row.notificationId),
    kind,
    restaurantName: text(row.restaurantName),
    city: text(row.city),
    itemName: text(row.itemName),
    postId: text(row.postId),
    actorId: text(row.actorId),
    targetType: text(row.targetType),
    targetId: text(row.targetId),
  };
}

export function pushHref(target: PushOpenTarget): {
  pathname: string;
  params?: Record<string, string>;
} {
  if (target.kind === 'content_hidden' && target.targetType && target.targetId && target.targetType !== 'user') {
    return {
      pathname: '/(tabs)/appeal',
      params: { targetType: target.targetType, targetId: target.targetId },
    };
  }
  if (
    target.kind === 'content_hidden' ||
    target.kind === 'content_unhidden' ||
    target.kind === 'appeal_upheld' ||
    target.kind === 'appeal_restored'
  ) {
    return { pathname: '/(tabs)/notifications' };
  }
  if (target.kind === 'follow' && target.actorId) {
    return { pathname: '/(tabs)/diner', params: { userId: target.actorId } };
  }
  if ((target.kind === 'like' || target.kind === 'comment') && target.postId) {
    return { pathname: '/(tabs)', params: { postId: target.postId } };
  }
  if (target.kind === 'dish_trend' || (target.kind === 'saved_price_change' && target.itemName)) {
    if (target.restaurantName && target.itemName && target.city) {
      return {
        pathname: '/(tabs)/dish',
        params: {
          city_key: target.city,
          restaurant_key: target.restaurantName,
          item_key: target.itemName,
        },
      };
    }
  }
  if (
    (target.kind === 'go_verdict' || target.kind === 'bitter_trend' || target.kind === 'saved_price_change') &&
    target.restaurantName
  ) {
    return {
      pathname: '/(tabs)/restaurant',
      params: { name: target.restaurantName, city: target.city ?? '' },
    };
  }
  if (target.kind === 'budget_reminder') return { pathname: '/(tabs)/insights' };
  if (target.kind === 'moderation') return { pathname: '/(tabs)/moderation' };
  if (target.kind === 'account_security') return { pathname: '/(tabs)/profile' };
  return { pathname: '/(tabs)/notifications' };
}

export function subscribePushEvents(handlers: {
  onToken?: (token: string) => void;
  onOpen?: (target: PushOpenTarget) => void;
}): () => void {
  const Notifications = loadNotifications();
  if (!Notifications) return () => undefined;

  const tokenSub = Notifications.addPushTokenListener?.((event) => {
    const token = typeof event.data === 'string' ? event.data : '';
    if (token && handlers.onToken) handlers.onToken(token);
  });
  const responseSub = Notifications.addNotificationResponseReceivedListener?.((response) => {
    const target = parsePushOpenTarget(response.notification.request.content.data);
    if (target && handlers.onOpen) handlers.onOpen(target);
  });

  return () => {
    tokenSub?.remove();
    responseSub?.remove();
  };
}

export async function readLastPushOpen(): Promise<PushOpenTarget | null> {
  const Notifications = loadNotifications();
  if (!Notifications?.getLastNotificationResponseAsync) return null;
  try {
    const last = await Notifications.getLastNotificationResponseAsync();
    return parsePushOpenTarget(last?.notification.request.content.data);
  } catch {
    return null;
  }
}

export function configurePushHandler(): void {
  const Notifications = loadNotifications();
  if (!Notifications?.setNotificationHandler) return;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: false,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}
