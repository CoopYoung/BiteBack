import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '@/contexts/AuthContext';
import {
  deleteOwnReceipt,
  fetchReceiptHistory,
  historyCursorFrom,
  subscribeToUserReceipts,
  type HistoryCursor,
} from '@/lib/api';
import { showAlert } from '@/lib/alert';
import { coalesceAsync } from '@/lib/coalesce';
import { isUnfinishedDraft } from '@/lib/drafts';
import { HISTORY_SORTS, historySort, type HistorySort } from '@/lib/historySort';
import { normalizeReceiptSearch } from '@/lib/receiptSearch';
import { asNumber, formatCurrency, formatDate, getScoreColor } from '@/lib/utils';
import { Receipt } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE_SIZE = 20;

const SORT_LABELS: Record<HistorySort, string> = {
  newest: 'Newest',
  score: 'Best deal',
  spend: 'Highest spend',
};

export default function HistoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [draftQuery, setDraftQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [sort, setSort] = useState<HistorySort>('newest');
  const activeQueryRef = useRef('');
  const sortRef = useRef<HistorySort>('newest');
  const cursorRef = useRef<HistoryCursor | null>(null);
  const generation = useRef(0);

  const loadPage = useCallback(
    async (query: string, cursor: HistoryCursor | null, options?: { append?: boolean; silent?: boolean }) => {
      if (!user?.id) return;
      const append = options?.append === true;
      const silent = options?.silent === true;
      const requestId = ++generation.current;
      if (!silent && !append) {
        setIsLoading(true);
        setError(null);
      }
      try {
        const page = await fetchReceiptHistory(user.id, {
          query,
          limit: PAGE_SIZE,
          cursor,
          sort: sortRef.current,
        });
        if (requestId !== generation.current) return;
        setHasMore(page.length === PAGE_SIZE);
        setReceipts((current) => {
          const next = append ? [...current, ...page.filter((row) => !current.some((seen) => seen.id === row.id))] : page;
          const last = next[next.length - 1];
          cursorRef.current = last ? historyCursorFrom(last, sortRef.current) : null;
          return next;
        });
        if (silent) setError(null);
      } catch {
        if (requestId !== generation.current) return;
        if (append) showAlert('Error', 'Could not load more scans');
        else if (!silent) setError('Failed to load scans');
      } finally {
        if (requestId === generation.current && !silent && !append) setIsLoading(false);
      }
    },
    [user?.id],
  );

  useFocusEffect(
    useCallback(() => {
      void loadPage(activeQueryRef.current, null);
    }, [loadPage]),
  );

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const reload = coalesceAsync(() => {
      if (!active) return Promise.resolve();
      return loadPage(activeQueryRef.current, null, { silent: true });
    });
    const unsubscribe = subscribeToUserReceipts(user.id, () => {
      reload();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [user?.id, loadPage]);

  const chooseSort = useCallback(
    (next: HistorySort) => {
      const value = historySort(next);
      if (sortRef.current === value) return;
      sortRef.current = value;
      setSort(value);
      void loadPage(activeQueryRef.current, null);
    },
    [loadPage],
  );

  const submitSearch = useCallback(() => {
    const next = normalizeReceiptSearch(draftQuery);
    activeQueryRef.current = next;
    setDraftQuery(next);
    setActiveQuery(next);
    void loadPage(next, null);
  }, [draftQuery, loadPage]);

  const loadMore = useCallback(() => {
    if (!hasMore || isLoading || isLoadingMore) return;
    setIsLoadingMore(true);
    void loadPage(activeQueryRef.current, cursorRef.current, { append: true }).finally(() => {
      setIsLoadingMore(false);
    });
  }, [hasMore, isLoading, isLoadingMore, loadPage]);

  const handleReceiptPress = useCallback(
    (receiptId: string) => {
      router.push({ pathname: '/(tabs)/results', params: { receiptId } });
    },
    [router],
  );

  const handleDiscard = useCallback(
    (receiptId: string) => {
      showAlert('Discard scan', 'This unfinished scan and its photo will be deleted.', [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await deleteOwnReceipt(receiptId);
                await loadPage(activeQueryRef.current, null);
              } catch {
                showAlert('Error', 'Could not discard this scan');
              }
            })();
          },
        },
      ]);
    },
    [loadPage],
  );

  const renderReceiptItem = useCallback(
    ({ item }: { item: Receipt }) => {
      const unfinished = isUnfinishedDraft(item);
      return (
        <View style={[styles.receiptCard, unfinished && styles.draftCard]}>
          <TouchableOpacity
            testID="history-receipt-card"
            onPress={() => handleReceiptPress(item.id)}
            activeOpacity={0.7}
          >
            <View style={styles.receiptHeader}>
              <Text testID="history-receipt-name" style={styles.restaurantName}>
                {unfinished ? 'Unfinished scan' : item.restaurant_name}
              </Text>
              {unfinished ? (
                <Text testID="history-receipt-draft" style={styles.draftBadge}>
                  Unfinished
                </Text>
              ) : (
                <Text style={[styles.value, { color: getScoreColor(item.calories_per_dollar ?? 0) }]}>
                  {asNumber(item.calories_per_dollar).toFixed(0)} cals/$
                </Text>
              )}
            </View>
            <View style={styles.receiptFooter}>
              <Text style={styles.stats}>
                {unfinished
                  ? 'Finish or discard this scan'
                  : `${item.total_calories} cal · ${formatCurrency(item.total)}`}
              </Text>
              {unfinished ? null : <Text style={styles.date}>{formatDate(item.created_at)}</Text>}
            </View>
          </TouchableOpacity>
          {unfinished ? (
            <TouchableOpacity
              testID="history-receipt-discard"
              onPress={() => handleDiscard(item.id)}
              style={styles.discardButton}
            >
              <Text style={styles.discardText}>Discard</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      );
    },
    [handleDiscard, handleReceiptPress],
  );

  const renderEmpty = () => {
    if (isLoading) {
      return <ActivityIndicator size="large" color={COLORS.primary} style={styles.loader} />;
    }
    if (error) {
      return (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            testID="history-retry"
            onPress={() => loadPage(activeQueryRef.current, null)}
            style={styles.retryButton}
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View style={styles.emptyState}>
        <Text testID="history-empty" style={styles.emptyText}>
          {activeQuery ? 'No scans match that search' : 'No scans yet. Start with your first meal!'}
        </Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.toolbar}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>All scans</Text>
          <TouchableOpacity testID="history-compare" onPress={() => router.push('/(tabs)/compare')}>
            <Text style={styles.compareLink}>Compare</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.searchRow}>
          <TextInput
            testID="history-search"
            style={styles.searchInput}
            placeholder="Search restaurants"
            placeholderTextColor={COLORS.gray400}
            value={draftQuery}
            onChangeText={setDraftQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={submitSearch}
          />
          <TouchableOpacity testID="history-search-submit" onPress={submitSearch} style={styles.searchButton}>
            <Text style={styles.searchButtonText}>Search</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.sortRow}>
          {HISTORY_SORTS.map((value) => {
            const selected = sort === value;
            return (
              <TouchableOpacity
                key={value}
                testID={`history-sort-${value}`}
                onPress={() => chooseSort(value)}
                style={[styles.sortButton, selected && styles.sortButtonOn]}
              >
                <Text style={[styles.sortText, selected && styles.sortTextOn]}>{SORT_LABELS[value]}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      <FlatList
        data={receipts}
        renderItem={renderReceiptItem}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={renderEmpty}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          isLoadingMore ? (
            <ActivityIndicator testID="history-loading-more" color={COLORS.primary} style={styles.loadMore} />
          ) : hasMore ? (
            <TouchableOpacity testID="history-load-more" onPress={loadMore} style={styles.loadMore}>
              <Text style={styles.loadMoreText}>Load more</Text>
            </TouchableOpacity>
          ) : receipts.length > 0 ? (
            <Text testID="history-end" style={styles.endText}>
              No more scans
            </Text>
          ) : null
        }
        contentContainerStyle={styles.content}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
  },
  toolbar: {
    paddingHorizontal: THEME.spacing.md,
    paddingTop: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: THEME.fonts.xxl,
    fontWeight: 'bold',
    color: COLORS.white,
  },
  compareLink: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  searchRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  searchInput: {
    flex: 1,
    backgroundColor: COLORS.gray800,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    fontSize: THEME.fonts.base,
  },
  searchButton: {
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    justifyContent: 'center',
  },
  searchButtonText: {
    color: COLORS.dark,
    fontWeight: 'bold',
    fontSize: THEME.fonts.sm,
  },
  sortRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  sortButton: {
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.gray800,
  },
  sortButtonOn: {
    backgroundColor: COLORS.primary,
  },
  sortText: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  sortTextOn: {
    color: COLORS.dark,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  receiptCard: {
    backgroundColor: COLORS.gray800,
    borderLeftWidth: 4,
    borderLeftColor: COLORS.primary,
    padding: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
  },
  draftCard: {
    borderLeftColor: COLORS.warning,
  },
  draftBadge: {
    color: COLORS.warning,
    fontWeight: 'bold',
    fontSize: THEME.fonts.sm,
    marginLeft: THEME.spacing.sm,
  },
  discardButton: {
    alignSelf: 'flex-end',
    marginTop: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
  },
  discardText: {
    color: COLORS.danger,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  receiptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: THEME.spacing.sm,
  },
  restaurantName: {
    flex: 1,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
    color: COLORS.white,
  },
  value: {
    fontWeight: 'bold',
    fontSize: THEME.fonts.lg,
  },
  receiptFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stats: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray400,
  },
  date: {
    fontSize: THEME.fonts.sm,
    color: COLORS.gray500,
  },
  loader: {
    marginVertical: THEME.spacing.lg,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.xl,
  },
  emptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  retryText: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  loadMore: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.md,
  },
  loadMoreText: {
    color: COLORS.primary,
    fontWeight: '600',
    fontSize: THEME.fonts.base,
  },
  endText: {
    color: COLORS.gray500,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
    paddingVertical: THEME.spacing.md,
  },
});
