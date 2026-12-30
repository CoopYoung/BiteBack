import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SegmentedControl } from '@/components/SegmentedControl';
import { RestaurantComparePanel } from '@/components/RestaurantComparePanel';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchCityBitterScores,
  fetchReceiptHistory,
  historyCursorFrom,
  type BitterScore,
  type HistoryCursor,
} from '@/lib/api';
import { BitterScaleBadge } from '@/components/BitterScaleBadge';
import { EmptyState } from '@/components/EmptyState';
import { cityKey, restaurantKey } from '@/lib/restaurantKeys';
import { showAlert } from '@/lib/alert';
import { compareMeals, type MealComparison } from '@/lib/compare';
import {
  compareRestaurantParams,
  parseCompareMode,
  parseCompareRestaurantParams,
  type CompareMode,
  type CompareRestaurantRef,
} from '@/lib/compareRestaurants';
import { isUnfinishedDraft } from '@/lib/drafts';
import { asNumber, formatCurrency, formatDate, getScoreColor } from '@/lib/utils';
import type { Receipt } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

const PAGE_SIZE = 20;

export default function CompareScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const params = useLocalSearchParams<{
    mode?: string;
    r1?: string;
    c1?: string;
    r2?: string;
    c2?: string;
    r3?: string;
    c3?: string;
  }>();
  const [mode, setMode] = useState<CompareMode>(parseCompareMode(params.mode));
  const [restaurantPicks, setRestaurantPicks] = useState<CompareRestaurantRef[]>(
    parseCompareRestaurantParams(params),
  );
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [bitterScores, setBitterScores] = useState<BitterScore[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const generation = useRef(0);
  const cursorRef = useRef<HistoryCursor | null>(null);

  const loadPage = useCallback(
    async (cursor: HistoryCursor | null, options?: { append?: boolean }) => {
      if (!user?.id) return;
      const append = options?.append === true;
      const requestId = ++generation.current;
      if (!append) {
        setIsLoading(true);
        setError(null);
      }
      try {
        const page = await fetchReceiptHistory(user.id, { limit: PAGE_SIZE, cursor });
        if (!append) {
          // Load every city: a diner's history can include meals from other cities.
          const scores = await fetchCityBitterScores().catch(() => [] as BitterScore[]);
          if (requestId === generation.current) setBitterScores(scores);
        }
        if (requestId !== generation.current) return;
        setHasMore(page.length === PAGE_SIZE);
        setReceipts((current) => {
          const next = append ? [...current, ...page.filter((row) => !current.some((seen) => seen.id === row.id))] : page;
          const last = next[next.length - 1];
          cursorRef.current = last ? historyCursorFrom(last, 'newest') : null;
          return next;
        });
      } catch {
        if (requestId !== generation.current) return;
        if (append) showAlert('Error', 'Could not load more scans');
        else setError('Failed to load scans');
      } finally {
        if (requestId === generation.current && !append) setIsLoading(false);
        if (requestId === generation.current && append) setIsLoadingMore(false);
      }
    },
    [user?.id],
  );

  useFocusEffect(
    useCallback(() => {
      void loadPage(null);
    }, [loadPage]),
  );

  const paramKey = [
    params.mode,
    params.r1,
    params.c1,
    params.r2,
    params.c2,
    params.r3,
    params.c3,
  ]
    .map((value) => (Array.isArray(value) ? value[0] : value) ?? '')
    .join('|');

  useEffect(() => {
    setMode(parseCompareMode(params.mode));
    setRestaurantPicks(parseCompareRestaurantParams(params));
    // paramKey changes only when a compare query value changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramKey]);

  useEffect(() => {
    router.setParams(compareRestaurantParams(mode, restaurantPicks));
  }, [mode, restaurantPicks, router]);

  const scored = receipts.filter((receipt) => !isUnfinishedDraft(receipt));
  const chosen = selectedIds
    .map((id) => scored.find((receipt) => receipt.id === id))
    .filter((receipt): receipt is Receipt => receipt != null);
  const comparison = chosen.length === 2 ? compareMeals(chosen[0], chosen[1]) : null;

  const toggleMeal = useCallback((id: string) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((selected) => selected !== id);
      if (current.length >= 2) return [current[1], id];
      return [...current, id];
    });
  }, []);

  const renderMeal = useCallback(
    ({ item }: { item: Receipt }) => {
      const selected = selectedIds.includes(item.id);
      return (
        <TouchableOpacity
          testID="compare-meal"
          onPress={() => toggleMeal(item.id)}
          style={[styles.mealCard, selected && styles.mealSelected]}
        >
          <View style={styles.mealHeader}>
            <Text testID="compare-meal-name" style={styles.mealName}>
              {item.restaurant_name}
            </Text>
            <Text style={[styles.score, { color: getScoreColor(asNumber(item.calories_per_dollar)) }]}>
              {asNumber(item.calories_per_dollar).toFixed(0)} cal/$
            </Text>
          </View>
          <View style={styles.mealFooter}>
            <Text style={styles.meta}>
              {asNumber(item.total_calories)} cal, {formatCurrency(item.total)}
            </Text>
            {selected ? (
              <Text testID="compare-selected" style={styles.selectedLabel}>
                Selected
              </Text>
            ) : (
              <Text style={styles.meta}>{formatDate(item.created_at)}</Text>
            )}
          </View>
          <BitterScaleBadge
            score={
              bitterScores.find(
                (row) =>
                  row.restaurantKey === restaurantKey(item.restaurant_name) &&
                  row.cityKey === cityKey(item.location_city),
              ) ?? null
            }
            testID="compare-meal-bitter-scale"
            compact
          />
        </TouchableOpacity>
      );
    },
    [bitterScores, selectedIds, toggleMeal],
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <ScreenHeader title="Compare" onBack={() => router.back()} backTestID="compare-back" />
        <SegmentedControl
          testID="compare-mode"
          value={mode}
          onChange={setMode}
          options={[
            { id: 'meals', label: 'Meals', testID: 'compare-mode-meals', accessibilityLabel: 'Compare meals' },
            {
              id: 'restaurants',
              label: 'Restaurants',
              testID: 'compare-mode-restaurants',
              accessibilityLabel: 'Compare restaurants',
            },
          ]}
        />
        {mode === 'meals' ? (
          <Text testID="compare-hint" style={styles.hint}>
            {comparison ? 'The higher calories per dollar is the better deal.' : 'Pick two scored meals.'}
          </Text>
        ) : null}
      </View>
      {mode === 'restaurants' ? (
        <FlatList
          data={[]}
          renderItem={() => null}
          ListHeaderComponent={
            user?.id ? (
              <RestaurantComparePanel
                userId={user.id}
                city={user.city ?? ''}
                selected={restaurantPicks}
                onChangeSelected={setRestaurantPicks}
              />
            ) : null
          }
          contentContainerStyle={styles.content}
        />
      ) : (
      <FlatList
        data={scored}
        renderItem={renderMeal}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={
          <>
            {!isLoading && !error && scored.length < 2 ? (
              <CompareEmpty
                isLoading={false}
                error={null}
                mealCount={scored.length}
                onRetry={() => {
                  void loadPage(null);
                }}
                onScan={() => router.push('/(tabs)/scan')}
              />
            ) : null}
            {comparison ? <Comparison comparison={comparison} bitterScores={bitterScores} chosen={chosen} /> : null}
          </>
        }
        ListEmptyComponent={
          isLoading || error ? (
            <CompareEmpty
              isLoading={isLoading}
              error={error}
              mealCount={scored.length}
              onRetry={() => {
                void loadPage(null);
              }}
              onScan={() => router.push('/(tabs)/scan')}
            />
          ) : null
        }
        onEndReached={() => {
          if (!hasMore || isLoading || isLoadingMore) return;
          setIsLoadingMore(true);
          void loadPage(cursorRef.current, { append: true });
        }}
        onEndReachedThreshold={0.4}
        ListFooterComponent={
          isLoadingMore ? (
            <ActivityIndicator color={COLORS.white} style={styles.loadMore} />
          ) : hasMore ? (
            <TouchableOpacity
              testID="compare-load-more"
              onPress={() => {
                setIsLoadingMore(true);
                void loadPage(cursorRef.current, { append: true });
              }}
              style={styles.loadMore}
            >
              <Text style={styles.loadMoreText}>Load more</Text>
            </TouchableOpacity>
          ) : scored.length > 0 ? (
            <Text testID="compare-end" style={styles.endText}>
              No more scans
            </Text>
          ) : null
        }
        contentContainerStyle={styles.content}
      />
      )}
    </SafeAreaView>
  );
}

function Comparison({
  comparison,
  bitterScores,
  chosen,
}: {
  comparison: MealComparison;
  bitterScores: BitterScore[];
  chosen: Receipt[];
}) {
  return (
    <View testID="compare-result" style={styles.result}>
      <View style={styles.columns}>
        <MealColumn
          meal={comparison.left}
          winnerId={comparison.winnerId}
          bitter={
            bitterScores.find(
              (row) =>
                row.restaurantKey === restaurantKey(comparison.left.name) &&
                row.cityKey === cityKey(chosen.find((meal) => meal.id === comparison.left.id)?.location_city),
            ) ??
            null
          }
        />
        <MealColumn
          meal={comparison.right}
          winnerId={comparison.winnerId}
          bitter={
            bitterScores.find(
              (row) =>
                row.restaurantKey === restaurantKey(comparison.right.name) &&
                row.cityKey === cityKey(chosen.find((meal) => meal.id === comparison.right.id)?.location_city),
            ) ??
            null
          }
        />
      </View>
      {comparison.winnerId == null ? (
        <Text testID="compare-tie" style={styles.tie}>
          Same value
        </Text>
      ) : (
        <Text testID="compare-gap" style={styles.gap}>
          {comparison.difference.toFixed(0)} more cal/$
        </Text>
      )}
    </View>
  );
}

function MealColumn({
  meal,
  winnerId,
  bitter,
}: {
  meal: MealComparison['left'];
  winnerId: string | null;
  bitter: BitterScore | null;
}) {
  const isWinner = winnerId === meal.id;
  return (
    <View testID="compare-column" style={styles.column}>
      <Text
        testID={isWinner ? 'compare-winner' : undefined}
        style={[styles.badge, isWinner ? styles.badgeWon : styles.badgeHidden]}
      >
        {isWinner ? 'Better deal' : ' '}
      </Text>
      <Text testID="compare-column-name" style={styles.columnName}>
        {meal.name}
      </Text>
      <Text testID="compare-score" style={[styles.columnScore, { color: getScoreColor(meal.score) }]}>
        {meal.score.toFixed(0)} cal/$
      </Text>
      <BitterScaleBadge score={bitter} testID="compare-bitter-scale" compact />
      <Text style={styles.meta}>
        {meal.calories} cal, {formatCurrency(meal.total)}
      </Text>
      <Text style={styles.meta}>{formatDate(meal.createdAt)}</Text>
    </View>
  );
}

function CompareEmpty({
  isLoading,
  error,
  mealCount,
  onRetry,
  onScan,
}: {
  isLoading: boolean;
  error: string | null;
  mealCount: number;
  onRetry: () => void;
  onScan: () => void;
}) {
  if (isLoading) {
    return <ActivityIndicator size="large" color={COLORS.white} style={styles.loader} />;
  }
  if (error) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>{error}</Text>
        <TouchableOpacity testID="compare-retry" onPress={onRetry} style={styles.retry}>
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <EmptyState
      testID="compare-empty"
      icon={<Icon name="compare" size={32} color={COLORS.gray300} />}
      title={mealCount === 1 ? 'One more meal to compare' : 'Need two meals'}
      body="Save two scored meals, then pick them here to see which is the better deal."
      ctaLabel="Scan a receipt"
      onCtaPress={onScan}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    paddingHorizontal: THEME.spacing.md,
    paddingTop: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  back: {
    padding: THEME.spacing.sm,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.semibold,
    color: COLORS.white,
  },
  hint: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  content: {
    paddingHorizontal: THEME.spacing.md,
    paddingBottom: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  result: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  columns: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  column: {
    flex: 1,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
    gap: THEME.spacing.xs,
  },
  badge: {
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  badgeWon: {
    color: COLORS.link,
  },
  badgeHidden: {
    color: COLORS.dark,
  },
  columnName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  columnScore: {
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
  },
  tie: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
  },
  gap: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
  },
  mealCard: {
    backgroundColor: COLORS.gray800,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
  },
  mealSelected: {
    borderColor: COLORS.hairline,
  },
  mealHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  mealName: {
    flex: 1,
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: '600',
  },
  score: {
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  mealFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  selectedLabel: {
    color: COLORS.link,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  meta: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  loader: {
    marginVertical: THEME.spacing.lg,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.xl,
    gap: THEME.spacing.md,
  },
  emptyText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
    paddingVertical: THEME.spacing.lg,
  },
  retry: {
    borderWidth: 1,
    borderColor: COLORS.hairline,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  retryText: {
    color: COLORS.link,
    fontWeight: '600',
  },
  loadMore: {
    alignItems: 'center',
    paddingVertical: THEME.spacing.md,
  },
  loadMoreText: {
    color: COLORS.link,
    fontWeight: '600',
  },
  endText: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    textAlign: 'center',
    paddingVertical: THEME.spacing.md,
  },
});
