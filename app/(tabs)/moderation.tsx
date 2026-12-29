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
import {
  actionContentReports,
  dismissContentReports,
  fetchIsModerator,
  fetchOpenReportQueue,
  hideContentTarget,
  unhideContentTarget,
} from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { REPORT_REASON_LABELS } from '@/lib/moderation';
import type { OpenReportGroup } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE = 20;

export default function ModerationScreen() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [rows, setRows] = useState<OpenReportGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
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
      setRows(await fetchOpenReportQueue(PAGE, 0));
    } catch {
      setError('Could not load the review queue');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const run = (label: string, work: () => Promise<void>) => {
    void (async () => {
      try {
        await work();
        await load();
      } catch {
        showAlert('Error', `Could not ${label}`);
      }
    })();
  };

  const renderItem = ({ item }: { item: OpenReportGroup }) => (
    <View style={styles.card} testID={`moderation-row-${item.target_id}`}>
      <Text style={styles.kind}>
        {item.target_type} · {item.report_count} {item.report_count === 1 ? 'report' : 'reports'}
      </Text>
      <Text testID="moderation-preview" style={styles.preview}>
        {item.preview || 'No preview'}
      </Text>
      <Text style={styles.reasons}>
        {item.reasons.map((reason) => REPORT_REASON_LABELS[reason] ?? reason).join(', ')}
      </Text>
      {item.hidden ? <Text style={styles.hidden}>Hidden</Text> : null}
      <View style={styles.actions}>
        <TouchableOpacity
          testID="moderation-hide"
          accessibilityRole="button"
          accessibilityLabel="Hide reported content"
          onPress={() => run('hide this content', () => hideContentTarget(item.target_type, item.target_id))}
        >
          <Text style={styles.action}>{item.hidden ? 'Keep hidden' : 'Hide'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="moderation-unhide"
          accessibilityRole="button"
          accessibilityLabel="Unhide reported content"
          onPress={() =>
            run('unhide this content', () => unhideContentTarget(item.target_type, item.target_id))
          }
        >
          <Text style={styles.action}>Unhide</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="moderation-dismiss"
          accessibilityRole="button"
          accessibilityLabel="Dismiss reports"
          onPress={() =>
            run('dismiss these reports', () => dismissContentReports(item.target_type, item.target_id))
          }
        >
          <Text style={styles.action}>Dismiss</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="moderation-action"
          accessibilityRole="button"
          accessibilityLabel="Action reports and hide content"
          onPress={() =>
            run('action these reports', () => actionContentReports(item.target_type, item.target_id))
          }
        >
          <Text style={styles.action}>Action</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <TouchableOpacity
          testID="moderation-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.back}
        >
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>Review queue</Text>
      </View>
      {allowed ? (
        <View style={styles.links}>
          <TouchableOpacity
            testID="moderation-appeals-link"
            onPress={() => router.push('/(tabs)/moderation-appeals')}
          >
            <Text style={styles.action}>Appeals</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="moderation-log-link"
            onPress={() => router.push('/(tabs)/moderation-log')}
          >
            <Text style={styles.action}>Action log</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error || !allowed ? (
        <View style={styles.empty}>
          <Text testID="moderation-denied" style={styles.emptyText}>
            {error ?? 'Moderator access required'}
          </Text>
          <TouchableOpacity testID="moderation-retry" onPress={() => void load()} style={styles.retry}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          testID="moderation-queue"
          data={rows}
          keyExtractor={(item) => `${item.target_type}:${item.target_id}`}
          renderItem={renderItem}
          ListEmptyComponent={
            <Text testID="moderation-empty" style={styles.emptyText}>
              No open reports
            </Text>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  back: {
    padding: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
  },
  links: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.sm,
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  card: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  kind: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  preview: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
  },
  reasons: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
  },
  hidden: {
    color: COLORS.warning,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.md,
  },
  action: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '700',
  },
  empty: {
    alignItems: 'center',
    padding: THEME.spacing.xl,
    gap: THEME.spacing.md,
  },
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
  retryText: {
    color: COLORS.primary,
    fontWeight: '600',
  },
});
