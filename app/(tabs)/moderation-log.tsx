import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ListRow } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import { fetchIsModerator, fetchModerationActions } from '@/lib/api';
import { MODERATION_ACTION_LABELS } from '@/lib/moderation';
import { formatDate } from '@/lib/utils';
import {
  MODERATION_ACTION_TARGETS,
  MODERATION_ACTIONS,
  type ModerationAction,
  type ModerationActionKind,
  type ModerationActionTarget,
} from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE = 20;

export default function ModerationLogScreen() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [rows, setRows] = useState<ModerationAction[]>([]);
  const [action, setAction] = useState<ModerationActionKind | null>(null);
  const [target, setTarget] = useState<ModerationActionTarget | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const moderator = await fetchIsModerator();
      setAllowed(moderator);
      if (!moderator) {
        setRows([]);
        setError('Moderator access required');
        return;
      }
      const page = await fetchModerationActions(action, target, PAGE, 0);
      setRows(page);
      setHasMore(page.length === PAGE);
    } catch {
      setError('Could not load the action log');
    } finally {
      setIsLoading(false);
    }
  }, [action, target]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const openTarget = (item: ModerationAction) => {
    if (item.target_type === 'appeal') {
      router.push('/(tabs)/moderation-appeals');
      return;
    }
    if (item.restaurant_name) {
      router.push({
        pathname: '/(tabs)/restaurant',
        params: { name: item.restaurant_name, city: item.restaurant_city ?? '' },
      });
      return;
    }
    const dinerId = item.target_type === 'user' ? item.target_id : item.target_author_id;
    if (dinerId) {
      router.push({ pathname: '/(tabs)/diner', params: { userId: dinerId } });
    }
  };

  const loadMore = () => {
    if (!hasMore || isLoading || isLoadingMore) return;
    setIsLoadingMore(true);
    void (async () => {
      try {
        const page = await fetchModerationActions(action, target, PAGE, rows.length);
        setRows((current) => [...current, ...page.filter((row) => !current.some((seen) => seen.id === row.id))]);
        setHasMore(page.length === PAGE);
      } catch {
        setError('Could not load the action log');
      } finally {
        setIsLoadingMore(false);
      }
    })();
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader
          title="Action log"
          onBack={() => router.back()}
          backTestID="moderation-log-back"
        />
      </View>
      <View style={styles.filters}>
        <Pressable
          testID="log-filter-action-all"
          accessibilityRole="button"
          accessibilityLabel="All actions"
          onPress={() => setAction(null)}
          style={[styles.chip, action == null && styles.chipOn]}
        >
          <Text style={[styles.chipText, action == null && styles.chipTextOn]}>All actions</Text>
        </Pressable>
        {MODERATION_ACTIONS.map((value) => (
          <Pressable
            key={value}
            testID={`log-filter-action-${value}`}
            accessibilityRole="button"
            accessibilityLabel={MODERATION_ACTION_LABELS[value]}
            onPress={() => setAction(value)}
            style={[styles.chip, action === value && styles.chipOn]}
          >
            <Text style={[styles.chipText, action === value && styles.chipTextOn]}>
              {MODERATION_ACTION_LABELS[value]}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.filters}>
        <Pressable
          testID="log-filter-target-all"
          accessibilityRole="button"
          accessibilityLabel="All targets"
          onPress={() => setTarget(null)}
          style={[styles.chip, target == null && styles.chipOn]}
        >
          <Text style={[styles.chipText, target == null && styles.chipTextOn]}>All targets</Text>
        </Pressable>
        {MODERATION_ACTION_TARGETS.map((value) => (
          <Pressable
            key={value}
            testID={`log-filter-target-${value}`}
            accessibilityRole="button"
            accessibilityLabel={value}
            onPress={() => setTarget(value)}
            style={[styles.chip, target === value && styles.chipOn]}
          >
            <Text style={[styles.chipText, target === value && styles.chipTextOn]}>{value}</Text>
          </Pressable>
        ))}
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error || !allowed ? (
        <View style={styles.empty}>
          <Text testID="moderation-log-denied" style={styles.emptyText}>
            {error ?? 'Moderator access required'}
          </Text>
          <Pressable
            testID="moderation-log-retry"
            accessibilityRole="button"
            accessibilityLabel="Retry"
            onPress={() => void load()}
            style={styles.retry}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          testID="moderation-log-list"
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <Text testID="moderation-log-empty" style={styles.emptyText}>
              No actions match these filters
            </Text>
          }
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : hasMore ? (
              <Pressable
                testID="moderation-log-load-more"
                accessibilityRole="button"
                accessibilityLabel="Load more"
                onPress={loadMore}
                style={styles.loadMore}
              >
                <Text style={styles.retryText}>Load more</Text>
              </Pressable>
            ) : null
          }
          renderItem={({ item }) => {
            const actor = item.actor_id == null ? 'Deleted account' : item.actor_name || 'Moderator';
            const excerpt = item.target_preview || item.restaurant_name || 'No excerpt';
            const canOpen =
              item.target_available &&
              (item.target_type === 'user' ||
                item.target_type === 'appeal' ||
                Boolean(item.restaurant_name) ||
                Boolean(item.target_author_id));
            const actionLabel = `${MODERATION_ACTION_LABELS[item.action]} · ${item.target_type}`;
            const targetLabel = `${item.target_type}: ${excerpt}`;
            return (
              <ListRow
                testID={`moderation-log-row-${item.id}`}
                title={actionLabel}
                subtitle={`${actor} · ${targetLabel} · ${item.reason || 'No reason recorded'} · ${formatDate(item.created_at)}`}
                accessibilityLabel={`${actionLabel}. ${actor}. ${targetLabel}`}
                onPress={canOpen ? () => openTarget(item) : undefined}
              />
            );
          }}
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
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.pagePadding,
    paddingBottom: THEME.spacing.sm,
  },
  chip: {
    minHeight: THEME.minTouch,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.full,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { color: COLORS.gray400, fontSize: THEME.fonts.sm, fontWeight: '600' },
  chipTextOn: { color: COLORS.dark },
  loader: { marginTop: THEME.spacing.xl },
  list: { paddingHorizontal: THEME.pagePadding, paddingBottom: THEME.spacing.lg, gap: THEME.spacing.sm },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  retry: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: COLORS.primary, fontWeight: '600', fontSize: THEME.fonts.base },
  loadMore: {
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: THEME.spacing.sm,
  },
});
