import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchUnreadNotificationCount,
  markNotificationsRead,
  refreshPushRegistration,
  registerPushToken,
  syncPushBadge,
} from '@/lib/api';
import {
  configurePushHandler,
  pushHref,
  readLastPushOpen,
  subscribePushEvents,
  type PushOpenTarget,
} from '@/lib/push';

async function openPushTarget(
  router: ReturnType<typeof useRouter>,
  userId: string,
  target: PushOpenTarget,
): Promise<void> {
  if (target.notificationId) {
    await markNotificationsRead(userId, [target.notificationId]).catch(() => undefined);
  }
  const unread = await fetchUnreadNotificationCount(userId).catch(() => 0);
  await syncPushBadge(unread);
  const href = pushHref(target);
  router.push(href as Parameters<typeof router.push>[0]);
}

/** Registers the device token, badge, and notification taps after sign-in. */
export function PushNotifications() {
  const { user, isSignedIn } = useAuth();
  const router = useRouter();
  const openedColdStart = useRef(false);

  useEffect(() => {
    configurePushHandler();
  }, []);

  useEffect(() => {
    if (!isSignedIn || !user?.id) {
      void syncPushBadge(0);
      return;
    }
    const userId = user.id;
    void registerPushToken(userId).catch(() => undefined);
    void fetchUnreadNotificationCount(userId)
      .then((count) => syncPushBadge(count))
      .catch(() => undefined);

    const unsubscribe = subscribePushEvents({
      onToken: (token) => {
        void refreshPushRegistration(userId, token);
      },
      onOpen: (target) => {
        void openPushTarget(router, userId, target);
      },
    });

    if (!openedColdStart.current) {
      openedColdStart.current = true;
      void readLastPushOpen().then((target) => {
        if (target) void openPushTarget(router, userId, target);
      });
    }

    const appState = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      void registerPushToken(userId).catch(() => undefined);
      void fetchUnreadNotificationCount(userId)
        .then((count) => syncPushBadge(count))
        .catch(() => undefined);
    });

    return () => {
      unsubscribe();
      appState.remove();
    };
  }, [isSignedIn, router, user?.id]);

  return null;
}
