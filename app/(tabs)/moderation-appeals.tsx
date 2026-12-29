import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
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
        <TouchableOpacity
          testID="appeal-restore"
          accessibilityRole="button"
          accessibilityLabel="Restore hidden item"
          style={styles.primary}
          onPress={() => decide(item, 'restored')}
        >
          <Text style={styles.primaryText}>Restore</Text>
        </TouchableOpacity>
        <TouchableOpacity
          testID="appeal-uphold"
          accessibilityRole="button"
          accessibilityLabel="Keep item hidden"
          onPress={() => decide(item, 'upheld')}
        >
          <Text style={styles.secondary}>Keep hidden</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <TouchableOpacity
          testID="appeals-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={styles.back}
        >
          <ArrowLeft size={22} color={COLORS.white} />
        </TouchableOpacity>
        <Text style={styles.title}>Appeals</Text>
      </View>
      {isLoading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />
      ) : error && rows.length === 0 ? (
        <View style={styles.empty}>
          <Text testID="appeals-denied" style={styles.emptyText}>
            {allowed ? error : error ?? 'Moderator access required'}
          </Text>
          <TouchableOpacity testID="appeals-retry" onPress={() => void load()} style={styles.retry}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          testID="appeals-queue"
          data={rows}
          keyExtractor={(item) => item.id}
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
                <TouchableOpacity testID="appeals-action-retry" onPress={retryAction} style={styles.retry}>
                  <Text style={styles.retryText}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : null
          }
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : hasMore ? (
              <TouchableOpacity testID="appeals-load-more" onPress={loadMore}>
                <Text style={styles.retryText}>Load more</Text>
              </TouchableOpacity>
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
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  back: { padding: THEME.spacing.sm },
  title: { color: COLORS.white, fontSize: THEME.fonts.lg, fontWeight: '600' },
  loader: { marginTop: THEME.spacing.xl },
  card: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  kind: { color: COLORS.gray400, fontSize: THEME.fonts.sm },
  preview: { color: COLORS.white, fontSize: THEME.fonts.base },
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
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: THEME.spacing.md },
  primary: {
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  primaryText: { color: COLORS.dark, fontWeight: '700', fontSize: THEME.fonts.sm },
  secondary: { color: COLORS.primary, fontSize: THEME.fonts.sm, fontWeight: '700' },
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
  inlineError: {
    marginHorizontal: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
});
