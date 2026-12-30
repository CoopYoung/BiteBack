import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { ListSkeleton } from '@/components/ListSkeleton';
import { RowMotion } from '@/components/RowMotion';
import { useRowExits } from '@/hooks/useRowExits';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SkeletonCrossfade } from '@/components/SkeletonCrossfade';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationsRead,
  syncPushBadge,
  timeIdCursorFrom,
  type TimeIdCursor,
} from '@/lib/api';
import {
  groupNotifications,
  isModerationNotice,
  notificationTargetUnavailable,
  notificationText,
  NOTIFICATION_UNAVAILABLE,
  type NotificationGroup,
} from '@/lib/notifications';
import { formatDate } from '@/lib/utils';
import {
  readDismissedNotificationIds,
  writeDismissedNotificationIds,
} from '@/lib/notificationDismissals';
import { showToast } from '@/lib/toast';
import type { AppNotification } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE_SIZE = 30;

function openTarget(router: ReturnType<typeof useRouter>, group: NotificationGroup): void {
  if (group.kind === 'content_hidden' && group.target_type && group.target_id && group.target_type !== 'user') {
    router.push({
      pathname: '/(tabs)/appeal',
      params: { targetType: group.target_type, targetId: group.target_id },
    });
    return;
  }
  if (isModerationNotice(group.kind)) return;
  if (group.kind === 'follow' && group.actor_id) {
    router.push({ pathname: '/(tabs)/diner', params: { userId: group.actor_id } });
    return;
  }
  if ((group.kind === 'like' || group.kind === 'comment') && group.post_id) {
    if (group.receipt_id) {
      router.push({ pathname: '/(tabs)/results', params: { receiptId: group.receipt_id } });
      return;
    }
    router.push({ pathname: '/(tabs)', params: { postId: group.post_id } });
    return;
  }
  if (group.kind === 'dish_trend' || (group.kind === 'saved_price_change' && group.item_name?.trim())) {
    const restaurant = group.restaurant_name?.trim();
    const item = group.item_name?.trim();
    const city = group.city?.trim();
    if (restaurant && item && city) {
      router.push({
        pathname: '/(tabs)/dish',
        params: {
          city_key: city,
          restaurant_key: restaurant,
          item_key: item,
        },
      });
    }
    return;
  }
  if (group.kind === 'go_verdict' || group.kind === 'bitter_trend' || group.kind === 'saved_price_change') {
    const name = group.restaurant_name?.trim();
    if (name) {
      router.push({
        pathname: '/(tabs)/restaurant',
        params: { name, city: group.city ?? '' },
      });
    }
    return;
  }
  if (group.kind === 'budget_reminder') {
    router.push('/(tabs)/insights');
    return;
  }
  if (group.kind === 'moderation') {
    router.push('/(tabs)/moderation');
    return;
  }
  if (group.kind === 'account_security') {
    router.push('/(tabs)/profile');
  }
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingMessage, setMissingMessage] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const dismissedRef = useRef<string[]>([]);
  const notificationExits = useRowExits();
  const cursorRef = useRef<TimeIdCursor | null>(null);
  const groups = groupNotifications(notes).filter(
    (group) => !group.ids.every((id) => dismissedIds.includes(id)),
  );

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const [rows, unread, dismissed] = await Promise.all([
        fetchNotifications(user.id, PAGE_SIZE),
        fetchUnreadNotificationCount(user.id),
        readDismissedNotificationIds(user.id),
      ]);
      dismissedRef.current = dismissed;
      setDismissedIds(dismissed);
      setNotes(rows);
      setUnreadCount(unread);
      await syncPushBadge(unread);
      setHasMore(rows.length === PAGE_SIZE);
      const last = rows[rows.length - 1];
      cursorRef.current = last ? timeIdCursorFrom(last) : null;
    } catch {
      setError('Could not load notifications');
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  const loadMore = useCallback(() => {
    if (!user?.id || !hasMore || isLoading || isLoadingMore) return;
    setIsLoadingMore(true);
    void (async () => {
      try {
        const rows = await fetchNotifications(user.id, PAGE_SIZE, cursorRef.current);
        setNotes((current) => {
          const next = [...current, ...rows.filter((row) => !current.some((seen) => seen.id === row.id))];
          const last = next[next.length - 1];
          cursorRef.current = last ? timeIdCursorFrom(last) : cursorRef.current;
          return next;
        });
        setHasMore(rows.length === PAGE_SIZE);
      } catch {
        setError('Could not load notifications');
      } finally {
        setIsLoadingMore(false);
      }
    })();
  }, [hasMore, isLoading, isLoadingMore, user?.id]);

  const handleMarkAll = useCallback(() => {
    if (!user?.id) return;
    void (async () => {
      try {
        await markAllNotificationsRead(user.id);
        const readAt = new Date().toISOString();
        setNotes((current) => current.map((note) => (note.read_at ? note : { ...note, read_at: readAt })));
        setUnreadCount(0);
        await syncPushBadge(0);
        showToast('success', 'Marked all as read');
      } catch {
        setError('Could not mark notifications read');
        showToast('error', 'Could not mark notifications read');
      }
    })();
  }, [user?.id]);

  const handleOpen = useCallback(
    (group: NotificationGroup) => {
      if (!user?.id) return;
      setMissingMessage(null);
      void (async () => {
        try {
          await markNotificationsRead(user.id, group.ids);
          const readAt = new Date().toISOString();
          setNotes((current) =>
            current.map((note) =>
              group.ids.includes(note.id) && note.read_at == null ? { ...note, read_at: readAt } : note
            )
          );
          setUnreadCount((count) => {
            const next = Math.max(0, count - group.ids.filter((id) => {
              const row = notes.find((note) => note.id === id);
              return row?.read_at == null;
            }).length);
            void syncPushBadge(next);
            return next;
          });
        } catch {
          // Opening the item still proceeds if the read mark fails.
        }
        if (notificationTargetUnavailable(group)) {
          setMissingMessage(NOTIFICATION_UNAVAILABLE);
          return;
        }
        openTarget(router, group);
      })();
    },
    [notes, router, user?.id]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <Screen>
      <ScreenHeader
        title="Notifications"
        onBack={() => router.back()}
        backTestID="notifications-back"
        trailing={
          <View style={styles.headerTrail}>
            {unreadCount > 0 ? (
              <Text testID="notifications-unread-count" style={styles.badge} accessibilityLabel={`${unreadCount} unread`}>
                {unreadCount}
              </Text>
            ) : null}
            <TouchableOpacity
              testID="notifications-settings"
              onPress={() => router.push({ pathname: '/(tabs)/notification-settings', params: { from: 'notifications' } })}
              style={styles.textButton}
              accessibilityRole="button"
              accessibilityLabel="Notification settings"
            >
              <Text style={styles.link}>Settings</Text>
            </TouchableOpacity>
          </View>
        }
      />
      {notes.length > 0 ? (
        <TouchableOpacity
          testID="notifications-mark-all"
          onPress={handleMarkAll}
          style={styles.markAll}
          accessibilityRole="button"
          accessibilityLabel="Mark all as read"
        >
          <Text style={styles.link}>Mark all as read</Text>
        </TouchableOpacity>
      ) : null}
      {missingMessage ? (
        <Text testID="notifications-missing" style={styles.missing}>
          {missingMessage}
        </Text>
      ) : null}
      <SkeletonCrossfade
        loading={isLoading && notes.length === 0}
        skeleton={<ListSkeleton testID="notifications-skeleton" accessibilityLabel="Loading notifications" />}
        style={styles.flex}
      >
      {error && notes.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            testID="notifications-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry"
            onPress={() => void load()}
            style={styles.textButton}
          >
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={groups}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <EmptyState
              testID="notifications-empty"
              icon={<Icon name="bell" size={32} color={COLORS.gray300} />}
              title="No notifications yet"
              body="Likes, comments, follows, saved-item changes, and notices about your hidden posts show up here."
              ctaLabel="See the leaderboard"
              onCtaPress={() => router.push('/(tabs)/leaderboard')}
            />
          }
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator testID="notifications-loading-more" color={COLORS.white} />
            ) : hasMore ? (
              <TouchableOpacity
                testID="notifications-load-more"
                accessibilityRole="button"
                accessibilityLabel="Load more"
                onPress={loadMore}
                style={styles.textButton}
              >
                <Text style={styles.retry}>Load more</Text>
              </TouchableOpacity>
            ) : notes.length > 0 ? (
              <Text testID="notifications-end" style={styles.emptyText}>
                No more notifications
              </Text>
            ) : null
          }
          renderItem={({ item }) => {
            const title = notificationText(
              item.kind,
              item.actor_name,
              item.restaurant_name,
              isModerationNotice(item.kind) ||
                item.kind === 'bitter_trend' ||
                item.kind === 'dish_trend' ||
                item.kind === 'saved_price_change'
                ? item.body
                : item.actor_count,
            );
            const subtitle = `${formatDate(item.created_at)} · ${item.read_at == null ? 'Unread' : 'Read'}`;
            return (
              <RowMotion
                exiting={notificationExits.ids.includes(item.id)}
              >
              <View style={[styles.rowWrap, item.read_at == null && styles.rowUnread]}>
              <View style={styles.flex}>
              <ListRow
                testID="notification-row"
                title={title}
                subtitle={subtitle}
                selected={item.read_at == null}
                onPress={() => handleOpen(item)}
                showChevron={false}
                embedded
                accessibilityLabel={`${title}. ${subtitle}`}
              />
              </View>
              <TouchableOpacity
                testID="notification-dismiss"
                onPress={() => {
                  if (!user?.id) return;
                  const count = item.ids.filter((id) => {
                    const note = notes.find((entry) => entry.id === id);
                    return note != null && note.read_at == null;
                  }).length;
                  const readAt = new Date().toISOString();
                  setNotes((current) =>
                    current.map((note) =>
                      item.ids.includes(note.id) && note.read_at == null
                        ? { ...note, read_at: readAt }
                        : note,
                    ),
                  );
                  setUnreadCount((current) => Math.max(0, current - count));
                  void markNotificationsRead(user.id, item.ids).catch(() => {
                    showToast('error', 'Could not mark this notification read');
                    void load();
                  });
                  notificationExits.start(item.id, () => {
                    const next = [...new Set([...dismissedRef.current, ...item.ids])];
                    dismissedRef.current = next;
                    setDismissedIds(next);
                    void writeDismissedNotificationIds(user.id, next);
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss notification"
                style={styles.dismiss}
              >
                <Icon name="close" size={18} color={COLORS.gray400} />
              </TouchableOpacity>
              </View>
              </RowMotion>
            );
          }}
        />
      )}
      </SkeletonCrossfade>
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerTrail: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  textButton: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
  },
  badge: {
    color: COLORS.dark,
    backgroundColor: COLORS.primary,
    minWidth: 24,
    textAlign: 'center',
    borderRadius: THEME.borderRadius.full,
    overflow: 'hidden',
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
    fontWeight: '600',
  },
  link: { color: COLORS.link, fontWeight: '600' },
  markAll: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
  },
  missing: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    paddingBottom: THEME.spacing.sm,
  },
  loader: { marginTop: THEME.spacing.xl },
  flex: { flex: 1 },
  list: { paddingVertical: THEME.spacing.md, gap: THEME.spacing.sm },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    paddingRight: THEME.spacing.xs,
  },
  rowUnread: { backgroundColor: COLORS.surfaceRaised },
  dismiss: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: { color: COLORS.gray400, fontSize: THEME.fonts.base, textAlign: 'center' },
  retry: { color: COLORS.link, fontWeight: '600' },
});
