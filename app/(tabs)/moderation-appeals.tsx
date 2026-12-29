import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { ScreenHeader } from '@/components/ScreenHeader';
import { decideContentAppeal, fetchIsModerator, fetchOpenAppealQueue } from '@/lib/api';
import { toUserMessage } from '@/lib/errorMessages';
import { APPEAL_NOTE_MAX, REPORT_REASON_LABELS } from '@/lib/moderation';
import type { OpenAppealGroup } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE = 20;

export default function ModerationAppealsScreen() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [rows, setRows] = useState<OpenAppealGroup[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retryKind, setRetryKind] = useState<'more' | 'decision' | null>(null);
  const [pendingDecision, setPendingDecision] = useState<{
    item: OpenAppealGroup;
    decision: 'upheld' | 'restored';
  } | null>(null);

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
      const page = await fetchOpenAppealQueue(PAGE, 0);
      setRows(page);
      setHasMore(page.length === PAGE);
    } catch (caught) {
      setError(toUserMessage(caught, 'Could not load appeals'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const loadMore = () => {
    if (!hasMore || isLoading || isLoadingMore) return;
    setIsLoadingMore(true);
    setActionError(null);
    void (async () => {
      try {
        const page = await fetchOpenAppealQueue(PAGE, rows.length);
        setRows((current) => [...current, ...page.filter((row) => !current.some((seen) => seen.id === row.id))]);
        setHasMore(page.length === PAGE);
        setRetryKind(null);
      } catch (caught) {
        setActionError(toUserMessage(caught, 'Could not load more appeals'));
        setRetryKind('more');
      } finally {
        setIsLoadingMore(false);
      }
    })();
  };

  const decide = (item: OpenAppealGroup, decision: 'upheld' | 'restored') => {
    setPendingDecision({ item, decision });
    void (async () => {
      try {
        await decideContentAppeal(item.id, decision, notes[item.id] ?? '');
        setActionError(null);
        setRetryKind(null);
        setPendingDecision(null);
        await load();
      } catch (caught) {
        setActionError(toUserMessage(caught, 'Could not save the appeal decision'));
        setRetryKind('decision');
      }
    })();
  };

  const retryAction = () => {
    if (retryKind === 'more') {
      loadMore();
      return;
    }
    if (retryKind === 'decision' && pendingDecision) {
      decide(pendingDecision.item, pendingDecision.decision);
    }
  };

  const renderItem = ({ item }: { item: OpenAppealGroup }) => (
    <View style={styles.card} testID={`appeal-row-${item.id}`}>
      <Text style={styles.kind}>
        {item.target_type} · {item.report_count} {item.report_count === 1 ? 'report' : 'reports'}
      </Text>
      <Text testID="appeal-preview" style={styles.preview}>
        {item.preview || 'No preview'}
      </Text>
      <Text style={styles.reason}>{item.reason}</Text>
      {item.reports.map((report, index) => (
        <Text key={`${item.id}-report-${index}`} style={styles.history}>
          {REPORT_REASON_LABELS[report.reason] ?? report.reason}
          {report.note ? ` · ${report.note}` : ''} · {report.status}
        </Text>
      ))}
      <TextInput
        testID={`appeal-note-${item.id}`}
        style={styles.input}
        placeholder="Optional note to the author"
        placeholderTextColor={COLORS.gray400}
        value={notes[item.id] ?? ''}
        onChangeText={(value) => setNotes((current) => ({ ...current, [item.id]: value }))}
        maxLength={APPEAL_NOTE_MAX}
      />
      <View style={styles.actions}>
        <Button
          testID="appeal-restore"
          title="Restore"
          accessibilityLabel="Restore hidden item"
          onPress={() => decide(item, 'restored')}
        />
        <Button
          testID="appeal-uphold"
          title="Keep hidden"
          accessibilityLabel="Keep item hidden"
          variant="secondary"
          onPress={() => decide(item, 'upheld')}
        />
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <ScreenHeader title="Appeals" onBack={() => router.back()} backTestID="appeals-back" />
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error && rows.length === 0 ? (
        <View style={styles.empty}>
          <Text testID="appeals-denied" style={styles.emptyText}>
            {allowed ? error : error ?? 'Moderator access required'}
          </Text>
          <Pressable
            testID="appeals-retry"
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
          testID="appeals-queue"
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          renderItem={renderItem}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <Text testID="appeals-empty" style={styles.emptyText}>
              No open appeals
            </Text>
          }
          ListHeaderComponent={
            actionError ? (
              <View style={styles.inlineError}>
                <Text testID="appeals-action-error" style={styles.emptyText}>
                  {actionError}
                </Text>
                <Pressable
                  testID="appeals-action-retry"
                  accessibilityRole="button"
                  accessibilityLabel="Retry"
                  onPress={retryAction}
                  style={styles.retry}
                >
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              </View>
            ) : null
          }
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : hasMore ? (
              <Pressable
                testID="appeals-load-more"
                accessibilityRole="button"
                accessibilityLabel="Load more"
                onPress={loadMore}
                style={styles.loadMore}
              >
                <Text style={styles.retryText}>Load more</Text>
              </Pressable>
            ) : null
          }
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
  list: { paddingBottom: THEME.spacing.lg, gap: THEME.spacing.sm },
  card: {
    marginHorizontal: THEME.pagePadding,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  kind: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  preview: { color: COLORS.white, fontSize: THEME.fonts.base, fontWeight: '600' },
  reason: { color: COLORS.gray300, fontSize: THEME.fonts.sm },
  history: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  input: {
    backgroundColor: COLORS.gray900,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    minHeight: THEME.minTouch,
  },
  actions: { gap: THEME.spacing.sm },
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
  inlineError: {
    marginHorizontal: THEME.pagePadding,
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
});
