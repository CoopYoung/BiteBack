import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useAuth } from '@/contexts/AuthContext';
import { fetchNotifications, markNotificationsRead, timeIdCursorFrom, type TimeIdCursor } from '@/lib/api';
import { isModerationNotice, notificationText } from '@/lib/notifications';
import { formatDate } from '@/lib/utils';
import type { AppNotification } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE_SIZE = 30;

export default function NotificationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [notes, setNotes] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef<TimeIdCursor | null>(null);

  const markShown = useCallback(
    async (rows: AppNotification[]) => {
      if (!user?.id || rows.length === 0) return;
      try {
        await markNotificationsRead(
          user.id,
          rows.map((row) => row.id)
        );
      } catch {
        // The list is already on screen. The unread count can clear on the next visit.
      }
    },
    [user?.id]
  );

  const load = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const rows = await fetchNotifications(user.id, PAGE_SIZE);
      setNotes(rows);
      setHasMore(rows.length === PAGE_SIZE);
      const last = rows[rows.length - 1];
      cursorRef.current = last ? timeIdCursorFrom(last) : null;
      await markShown(rows);
    } catch {
      setError('Could not load notifications');
    } finally {
      setIsLoading(false);
    }
  }, [markShown, user?.id]);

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
        await markShown(rows);
      } catch {
        setError('Could not load notifications');
      } finally {
        setIsLoadingMore(false);
      }
    })();
  }, [hasMore, isLoading, isLoadingMore, markShown, user?.id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader
          title="Notifications"
          onBack={() => router.back()}
          backTestID="notifications-back"
        />
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error && notes.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            testID="notifications-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry"
            onPress={() => void load()}
            style={styles.retryHit}
          >
            <Text style={styles.retry}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={notes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <EmptyState
              testID="notifications-empty"
              icon={<Icon name="bell" size={32} color={COLORS.primary} />}
              title="No notifications yet"
              body="Likes, comments, follows, Go verdicts, and notices about your hidden posts show up here."
              ctaLabel="See the leaderboard"
              onCtaPress={() => router.push('/(tabs)/leaderboard')}
            />
          }
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator testID="notifications-loading-more" color={COLORS.primary} />
            ) : hasMore ? (
              <TouchableOpacity
                testID="notifications-load-more"
                accessibilityRole="button"
                accessibilityLabel="Load more"
                onPress={loadMore}
                style={styles.retryHit}
              >
                <Text style={styles.retry}>Load more</Text>
              </TouchableOpacity>
            ) : notes.length > 0 ? (
              <Text testID="notifications-end" style={styles.emptyText}>
                No more notifications
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <ListRow
              testID="notification-row"
              title={notificationText(item.kind, item.actor_name, item.restaurant_name, item.body)}
              subtitle={formatDate(item.created_at)}
              selected={item.read_at == null}
              onPress={
                item.kind === 'content_hidden' &&
                item.target_type &&
                item.target_id &&
                item.target_type !== 'user'
                  ? () =>
                      router.push({
                        pathname: '/(tabs)/appeal',
                        params: { targetType: item.target_type, targetId: item.target_id },
                      })
                  : !isModerationNotice(item.kind) && item.actor_id
                    ? () =>
                        router.push({ pathname: '/(tabs)/diner', params: { userId: item.actor_id } })
                    : undefined
              }
            />
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.dark },
  top: {
    paddingHorizontal: THEME.pagePadding,
    paddingVertical: THEME.spacing.sm,
  },
  loader: { marginTop: THEME.spacing.xl },
  list: { padding: THEME.pagePadding, gap: THEME.spacing.sm },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: { color: COLORS.gray400, fontSize: THEME.fonts.base, textAlign: 'center' },
  retryHit: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  retry: { color: COLORS.primary, fontWeight: '600', fontSize: THEME.fonts.base },
});
