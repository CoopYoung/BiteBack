import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import {
  configurePushHandler,
  getPushPermissionState,
  hasAskedPushPermission,
  markAskedPushPermission,
  openSystemNotificationSettings,
  parsePushOpenTarget,
  pushHref,
  pushSupport,
  pushUnavailableCopy,
  readExpoPushToken,
  readLastPushOpen,
  readStoredPushToken,
  requestPushPermission,
  setAppBadgeCount,
  subscribePushEvents,
  writeStoredPushToken,
} from '@/lib/push';

describe('push support', () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOs });
    (Constants as { appOwnership: string | null }).appOwnership = null;
  });

  it('disables push on web, demo, and Expo Go Android', () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    expect(pushSupport(false)).toEqual({ supported: false, reason: 'web' });
    expect(pushSupport(true).reason).toBe('demo');
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    (Constants as { appOwnership: string | null }).appOwnership = 'expo';
    expect(pushSupport(false)).toEqual({ supported: false, reason: 'expo-go-android' });
    expect(pushUnavailableCopy('expo-go-android')).toMatch(/development build/);
    expect(pushUnavailableCopy('web')).toMatch(/browser/);
    expect(pushUnavailableCopy('demo')).toMatch(/Demo/);
    expect(pushUnavailableCopy(null)).toMatch(/not available/);
  });
});

describe('push tap targets', () => {
  it('opens a saved dish, restaurant, or the inbox', () => {
    expect(
      pushHref({
        notificationId: 'n1',
        kind: 'dish_trend',
        restaurantName: 'Crowd Kitchen',
        city: 'Austin',
        itemName: 'chicken burrito',
        postId: null,
        actorId: null,
        targetType: null,
        targetId: null,
      }),
    ).toEqual({
      pathname: '/(tabs)/dish',
      params: {
        city_key: 'Austin',
        restaurant_key: 'Crowd Kitchen',
        item_key: 'chicken burrito',
      },
    });
    expect(
      pushHref({
        notificationId: 'n2',
        kind: 'go_verdict',
        restaurantName: 'Taco Stand',
        city: 'Austin',
        itemName: null,
        postId: 'p1',
        actorId: 'u2',
        targetType: null,
        targetId: null,
      }).pathname,
    ).toBe('/(tabs)/restaurant');
    expect(parsePushOpenTarget({ kind: 'follow', actorId: 'u2' })?.actorId).toBe('u2');
    expect(parsePushOpenTarget(null)).toBeNull();
    expect(parsePushOpenTarget({ kind: '' })).toBeNull();
    expect(pushHref(parsePushOpenTarget({ kind: 'budget_reminder' })!).pathname).toBe('/(tabs)/insights');
    expect(pushHref(parsePushOpenTarget({ kind: 'like', postId: 'p1' })!).pathname).toBe('/(tabs)');
    expect(pushHref(parsePushOpenTarget({ kind: 'moderation' })!).pathname).toBe('/(tabs)/moderation');
    expect(pushHref(parsePushOpenTarget({ kind: 'account_security' })!).pathname).toBe('/(tabs)/profile');
    expect(
      pushHref(
        parsePushOpenTarget({
          kind: 'content_hidden',
          targetType: 'review',
          targetId: 'r1',
        })!,
      ).pathname,
    ).toBe('/(tabs)/appeal');
    expect(pushHref(parsePushOpenTarget({ kind: 'content_unhidden' })!).pathname).toBe(
      '/(tabs)/notifications',
    );
  });
});

describe('native push helpers', () => {
  const originalOs = Platform.OS;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    (Constants as { appOwnership: string | null }).appOwnership = null;
    jest.clearAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOs });
  });

  it('reads and writes permission, token, badge, and last tap', async () => {
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true, status: 'granted' });
    await expect(getPushPermissionState()).resolves.toBe('granted');
    (Notifications.getPermissionsAsync as jest.Mock).mockResolvedValue({ granted: false, status: 'denied' });
    await expect(getPushPermissionState()).resolves.toBe('denied');
    (Notifications.requestPermissionsAsync as jest.Mock).mockResolvedValue({ granted: true, status: 'granted' });
    await expect(requestPushPermission()).resolves.toBe('granted');
    (Notifications.getExpoPushTokenAsync as jest.Mock).mockResolvedValue({ data: 'ExponentPushToken[abc]' });
    await expect(readExpoPushToken()).resolves.toBe('ExponentPushToken[abc]');
    await setAppBadgeCount(3);
    expect(Notifications.setBadgeCountAsync).toHaveBeenCalledWith(3);
    (Notifications.getLastNotificationResponseAsync as jest.Mock).mockResolvedValue({
      notification: { request: { content: { data: { kind: 'follow', actorId: 'u2' } } } },
    });
    await expect(readLastPushOpen()).resolves.toEqual(expect.objectContaining({ kind: 'follow' }));
    configurePushHandler();
    expect(Notifications.setNotificationHandler).toHaveBeenCalled();
    const stop = subscribePushEvents({
      onToken: jest.fn(),
      onOpen: jest.fn(),
    });
    stop();
    await writeStoredPushToken('ExponentPushToken[abc]');
    await readStoredPushToken();
    await writeStoredPushToken(null);
    await markAskedPushPermission('user-1');
    await hasAskedPushPermission('user-1');
    await openSystemNotificationSettings();
    expect(AsyncStorage.setItem).toHaveBeenCalled();
  });
});
