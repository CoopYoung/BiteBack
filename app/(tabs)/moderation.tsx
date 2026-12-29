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
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { ScreenHeader } from '@/components/ScreenHeader';
import {
  actionContentReports,
  dismissContentReports,
  fetchIsModerator,
  fetchOpenReportQueue,
  fetchOpenScoreFlags,
  hideContentTarget,
  reviewScoreFlag,
  unhideContentTarget,
} from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { REPORT_REASON_LABELS } from '@/lib/moderation';
import type { OpenReportGroup, OpenScoreFlag } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE = 20;

export default function ModerationScreen() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [rows, setRows] = useState<OpenReportGroup[]>([]);
  const [flags, setFlags] = useState<OpenScoreFlag[]>([]);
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
        setFlags([]);
        setError('Moderator access required');
        return;
      }
      setRows(await fetchOpenReportQueue(PAGE, 0));
      setFlags(await fetchOpenScoreFlags(PAGE, 0));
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
        {item.target_type}, {item.report_count} {item.report_count === 1 ? 'report' : 'reports'}
      </Text>
      <Text testID="moderation-preview" style={styles.preview}>
        {item.preview || 'No preview'}
      </Text>
      <Text style={styles.reasons}>
        {item.reasons.map((reason) => REPORT_REASON_LABELS[reason] ?? reason).join(', ')}
      </Text>
      {item.hidden ? <Text style={styles.hidden}>Hidden</Text> : null}
      <View style={styles.actions}>
        <Button
          testID="moderation-hide"
          title={item.hidden ? 'Keep hidden' : 'Hide'}
          accessibilityLabel="Hide reported content"
          variant="secondary"
          onPress={() => run('hide this content', () => hideContentTarget(item.target_type, item.target_id))}
        />
        <Button
          testID="moderation-unhide"
          title="Unhide"
          accessibilityLabel="Unhide reported content"
          variant="secondary"
          onPress={() =>
            run('unhide this content', () => unhideContentTarget(item.target_type, item.target_id))
          }
        />
        <Button
          testID="moderation-dismiss"
          title="Dismiss"
          accessibilityLabel="Dismiss reports"
          variant="secondary"
          onPress={() =>
            run('dismiss these reports', () => dismissContentReports(item.target_type, item.target_id))
          }
        />
        <Button
          testID="moderation-action"
          title="Hide and close"
          accessibilityLabel="Action reports and hide content"
          onPress={() =>
            run('action these reports', () => actionContentReports(item.target_type, item.target_id))
          }
        />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader
          title="Review queue"
          onBack={() => router.back()}
          backTestID="moderation-back"
        />
      </View>
      {allowed ? (
        <View style={styles.links}>
          <ListRow
            testID="moderation-appeals-link"
            title="Appeals"
            accessibilityLabel="Open appeals queue"
            onPress={() => router.push('/(tabs)/moderation-appeals')}
          />
          <ListRow
            testID="moderation-log-link"
            title="Action log"
            accessibilityLabel="Open moderation action log"
            onPress={() => router.push('/(tabs)/moderation-log')}
          />
          <ListRow
            testID="moderation-health-link"
            title="App health"
            accessibilityLabel="Open app health"
            onPress={() => router.push('/(tabs)/moderation-health')}
          />
        </View>
      ) : null}
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.white} style={styles.loader} />
      ) : error || !allowed ? (
        <View style={styles.empty}>
          <Text testID="moderation-denied" style={styles.emptyText}>
            {error ?? 'Moderator access required'}
          </Text>
          <Pressable
            testID="moderation-retry"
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
          testID="moderation-queue"
          data={rows}
          keyExtractor={(item) => `${item.target_type}:${item.target_id}`}
          contentContainerStyle={styles.list}
          renderItem={renderItem}
          ListHeaderComponent={
            flags.length > 0 ? (
              <View testID="moderation-score-flags">
                <Text style={styles.flagTitle}>Rating bursts</Text>
                <FlatList
                  data={flags}
                  scrollEnabled={false}
                  keyExtractor={(item) => item.id}
                  renderItem={({ item }) => (
                    <View style={styles.card} testID={`moderation-score-flag-${item.id}`}>
                      <Text style={styles.kind}>
                        {item.rating_count} ratings from new accounts
                      </Text>
                      <Text style={styles.preview}>
                        {item.restaurant_name}
                        {item.city ? `, ${item.city}` : ''}
                      </Text>
                      <View style={styles.actions}>
                        <Button
                          testID="moderation-score-clear"
                          title="Clear flag"
                          accessibilityLabel="Clear rating burst flag"
                          variant="secondary"
                          onPress={() =>
                            run('clear this score flag', () => reviewScoreFlag(item.id, 'cleared'))
                          }
                        />
                        <Button
                          testID="moderation-score-confirm"
                          title="Keep excluded"
                          accessibilityLabel="Confirm rating burst and keep scores excluded"
                          onPress={() =>
                            run('confirm this score flag', () =>
                              reviewScoreFlag(item.id, 'confirmed'),
                            )
                          }
                        />
                      </View>
                    </View>
                  )}
                />
              </View>
            ) : null
          }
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
    backgroundColor: COLORS.bg,
  },
  top: {
    paddingHorizontal: THEME.pagePadding,
    paddingVertical: THEME.spacing.sm,
  },
  links: {
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.pagePadding,
    paddingBottom: THEME.spacing.sm,
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  list: {
    paddingBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  card: {
    marginHorizontal: THEME.pagePadding,
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  flagTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
    marginHorizontal: THEME.pagePadding,
    marginBottom: THEME.spacing.sm,
  },
  kind: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.regular,
  },
  preview: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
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
    gap: THEME.spacing.sm,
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
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    color: COLORS.link,
    fontWeight: '600',
    fontSize: THEME.fonts.base,
  },
});
