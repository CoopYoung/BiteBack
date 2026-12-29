import { useCallback, useState } from 'react';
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
import { ArrowLeft } from 'lucide-react-native';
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
        <TouchableOpacity
          testID="moderation-log-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.back}
        >
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>Action log</Text>
      </View>
      <View style={styles.filters}>
        <TouchableOpacity
          testID="log-filter-action-all"
          onPress={() => setAction(null)}
          style={[styles.chip, action == null && styles.chipOn]}
        >
          <Text style={styles.chipText}>All actions</Text>
        </TouchableOpacity>
        {MODERATION_ACTIONS.map((value) => (
          <TouchableOpacity
            key={value}
            testID={`log-filter-action-${value}`}
            onPress={() => setAction(value)}
            style={[styles.chip, action === value && styles.chipOn]}
          >
            <Text style={styles.chipText}>{MODERATION_ACTION_LABELS[value]}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.filters}>
        <TouchableOpacity
          testID="log-filter-target-all"
          onPress={() => setTarget(null)}
          style={[styles.chip, target == null && styles.chipOn]}
        >
          <Text style={styles.chipText}>All targets</Text>
        </TouchableOpacity>
        {MODERATION_ACTION_TARGETS.map((value) => (
          <TouchableOpacity
            key={value}
            testID={`log-filter-target-${value}`}
            onPress={() => setTarget(value)}
            style={[styles.chip, target === value && styles.chipOn]}
          >
            <Text style={styles.chipText}>{value}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error || !allowed ? (
        <View style={styles.empty}>
          <Text testID="moderation-log-denied" style={styles.emptyText}>
            {error ?? 'Moderator access required'}
          </Text>
          <TouchableOpacity testID="moderation-log-retry" onPress={() => void load()} style={styles.retry}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          testID="moderation-log-list"
          data={rows}
          keyExtractor={(item) => item.id}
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
              <TouchableOpacity testID="moderation-log-load-more" onPress={loadMore}>
                <Text style={styles.retryText}>Load more</Text>
              </TouchableOpacity>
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
            return (
              <View style={styles.card} testID={`moderation-log-row-${item.id}`}>
                <Text style={styles.kind}>
                  {MODERATION_ACTION_LABELS[item.action]} · {item.target_type}
                </Text>
                <Text testID={`moderation-log-actor-${item.id}`} style={styles.preview}>
                  {actor}
                </Text>
                {canOpen ? (
                  <TouchableOpacity
                    testID={`moderation-log-target-${item.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${item.target_type}`}
                    onPress={() => openTarget(item)}
                  >
                    <Text style={styles.link}>
                      {item.target_type}: {excerpt}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <Text testID={`moderation-log-target-${item.id}`} style={styles.preview}>
                    {item.target_type}: {excerpt}
                  </Text>
                )}
                <Text style={styles.meta}>{item.reason || 'No reason recorded'}</Text>
                <Text style={styles.meta}>{formatDate(item.created_at)}</Text>
              </View>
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
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  back: { padding: THEME.spacing.sm },
  title: { color: COLORS.white, fontSize: THEME.fonts.lg, fontWeight: '600' },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.sm,
  },
  chip: {
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: THEME.spacing.xs,
  },
  chipOn: { borderColor: COLORS.primary },
  chipText: { color: COLORS.white, fontSize: THEME.fonts.sm },
  loader: { marginTop: THEME.spacing.xl },
  card: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.xs,
  },
  kind: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  preview: { color: COLORS.white, fontSize: THEME.fonts.base },
  link: { color: COLORS.primary, fontSize: THEME.fonts.base },
  meta: { color: COLORS.gray500, fontSize: THEME.fonts.sm },
  empty: { alignItems: 'center', padding: THEME.spacing.xl, gap: THEME.spacing.md },
  emptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  retry: {
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  retryText: { color: COLORS.primary, fontWeight: '600' },
});
