import { useCallback, useMemo, useState } from 'react';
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
import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/contexts/AuthContext';
import { fetchMyMonthlyInsights, setMyMonthlyBudget, type MonthlyInsights } from '@/lib/api';
import {
  INSIGHTS_MONTH_LOOKBACK,
  budgetProgress,
  currentLocalMonth,
  isValidMonthlyBudget,
  parseMonthlyBudget,
  shiftMonth,
} from '@/lib/insights';
import { asNumber, formatCurrency, getScoreColor } from '@/lib/utils';
import { formatBitterScore } from '@/lib/bitterScale';
import { COLORS, THEME } from '@/constants/colors';
import { CountUp } from '@/components/CountUp';
import { GrowBar } from '@/components/GrowBar';
import { ErrorShake } from '@/components/ErrorShake';
import { PressableScale } from '@/components/PressableScale';

function monthLabel(month: string): string {
  const start = `${month.slice(0, 7)}-01T00:00:00.000Z`;
  const date = new Date(start);
  if (!Number.isFinite(date.getTime())) return month;
  return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function savedCopy(amount: number): string {
  if (amount > 0) return `Saved ${formatCurrency(amount)} vs city median`;
  if (amount < 0) return `Overspent ${formatCurrency(Math.abs(amount))} vs city median`;
  return 'Even with the city median';
}

export default function InsightsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const currentMonth = currentLocalMonth();
  const oldestMonth = shiftMonth(currentMonth, -(INSIGHTS_MONTH_LOOKBACK - 1)) ?? currentMonth;
  const [month, setMonth] = useState(currentMonth);
  const [insights, setInsights] = useState<MonthlyInsights | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [budgetDraft, setBudgetDraft] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [budgetShake, setBudgetShake] = useState(0);
  const [isSavingBudget, setIsSavingBudget] = useState(false);

  const loadInsights = useCallback(async () => {
    if (!user?.id) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchMyMonthlyInsights(user.id, month);
      setInsights(data);
      setBudgetDraft(data.budget == null ? '' : String(data.budget));
    } catch {
      setError('Could not load monthly insights');
    } finally {
      setIsLoading(false);
    }
  }, [month, user?.id]);

  useFocusEffect(
    useCallback(() => {
      void loadInsights();
    }, [loadInsights]),
  );

  const canGoPrev = month > oldestMonth;
  const canGoNext = month < currentMonth;
  const progress = budgetProgress(insights?.spent ?? 0, insights?.budget ?? null);
  const overBudget = (insights?.budget ?? 0) > 0 && (insights?.spent ?? 0) > (insights?.budget ?? 0);

  const handlePrevMonth = useCallback(() => {
    const previous = shiftMonth(month, -1);
    if (previous && previous >= oldestMonth) setMonth(previous);
  }, [month, oldestMonth]);

  const handleNextMonth = useCallback(() => {
    const next = shiftMonth(month, 1);
    if (next && next <= currentMonth) setMonth(next);
  }, [currentMonth, month]);

  const handleSaveBudget = useCallback(() => {
    if (!user?.id || isSavingBudget) return;
    const parsed = parseMonthlyBudget(budgetDraft);
    if (budgetDraft.trim() !== '' && parsed == null) {
      setBudgetError('Enter a dollar amount, or leave it blank to clear.');
      setBudgetShake((value) => value + 1);
      return;
    }
    if (!isValidMonthlyBudget(parsed)) {
      setBudgetError('Enter an amount greater than 0 and at most 100000.');
      setBudgetShake((value) => value + 1);
      return;
    }
    setIsSavingBudget(true);
    setBudgetError(null);
    void (async () => {
      try {
        await setMyMonthlyBudget(user.id, parsed);
        await loadInsights();
      } catch {
        setBudgetError('Could not save this budget');
      } finally {
        setIsSavingBudget(false);
      }
    })();
  }, [budgetDraft, isSavingBudget, loadInsights, user?.id]);

  const meals = insights?.topMeals ?? [];

  const header = useMemo(
    () => (
      <View>
        <View style={styles.header}>
          <ScreenHeader title="Insights" onBack={() => router.back()} backTestID="insights-back" />
        </View>

        <View style={styles.monthRow}>
          <TouchableOpacity
            testID="insights-month-prev"
            onPress={handlePrevMonth}
            disabled={!canGoPrev}
            style={[styles.monthButton, !canGoPrev ? styles.monthButtonOff : null]}
          >
            <Text style={styles.monthButtonText}>Previous</Text>
          </TouchableOpacity>
          <Text testID="insights-month-label" style={styles.monthLabel}>
            {monthLabel(month)}
          </Text>
          <TouchableOpacity
            testID="insights-month-next"
            onPress={handleNextMonth}
            disabled={!canGoNext}
            style={[styles.monthButton, !canGoNext ? styles.monthButtonOff : null]}
          >
            <Text style={styles.monthButtonText}>Next</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionTitle}>Monthly budget</Text>
        <ErrorShake trigger={budgetShake}>
        <TextInput
          testID="insights-budget-input"
          value={budgetDraft}
          onChangeText={setBudgetDraft}
          keyboardType="decimal-pad"
          placeholder="Optional monthly amount"
          placeholderTextColor={COLORS.gray500}
          style={styles.input}
        />
        </ErrorShake>
        {budgetError ? (
          <Text testID="insights-budget-error" style={styles.errorText}>
            {budgetError}
          </Text>
        ) : null}
        <PressableScale
          testID="insights-budget-save"
          haptic="light"
          onPress={handleSaveBudget}
          style={styles.saveButton}
        >
          <Text style={styles.saveText}>{isSavingBudget ? 'Saving…' : 'Save budget'}</Text>
        </PressableScale>

        {isLoading ? (
          <ActivityIndicator color={COLORS.white} style={styles.spinner} />
        ) : error ? (
          <View style={styles.errorState}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity testID="insights-retry" onPress={() => { void loadInsights(); }}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : insights ? (
          <View>
            <Text style={styles.sectionTitle}>This month</Text>
            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <CountUp
                  testID="insights-spent"
                  value={insights.spent}
                  format={formatCurrency}
                  appearanceKey={`insights-spent-${month}`}
                  style={styles.statNumber}
                />
                <Text style={styles.statName}>Spent</Text>
              </View>
              <View style={styles.statBox}>
                <Text testID="insights-budget" style={styles.statNumber}>
                  {insights.budget == null ? 'No budget' : formatCurrency(insights.budget)}
                </Text>
                <Text style={styles.statName}>Budget</Text>
              </View>
            </View>
            {insights.budget != null ? (
              <GrowBar
                testID="insights-progress"
                progress={Math.min(1, progress)}
                appearanceKey={`insights-progress-${month}`}
                over={overBudget}
              />
            ) : (
              <Text style={styles.hint}>Set a monthly budget to track pace.</Text>
            )}
            <Text testID="insights-projected" style={styles.body}>
              Projected month-end spend {formatCurrency(insights.projectedSpend)}
            </Text>
            <Text testID="insights-receipts" style={styles.body}>
              {insights.receiptCount === 1 ? '1 receipt' : `${insights.receiptCount} receipts`}
            </Text>
            <Text testID="insights-cal-dollar" style={styles.body}>
              Average {asNumber(insights.avgCaloriesPerDollar).toFixed(0)} cal/$
            </Text>
            <Text testID="insights-bitter" style={styles.body}>
              {insights.avgBitterScale == null
                ? 'No Bitter Scale scores for these places yet'
                : `Average Bitter Scale ${formatBitterScore(insights.avgBitterScale)}`}
            </Text>
            <Text testID="insights-saved" style={styles.body}>
              {savedCopy(insights.savedVsMedian)}
            </Text>
            <Text style={styles.sectionTitle}>Best-value meals</Text>
          </View>
        ) : null}
      </View>
    ),
    [
      budgetDraft,
      budgetError,
      canGoNext,
      canGoPrev,
      error,
      handleNextMonth,
      handlePrevMonth,
      handleSaveBudget,
      insights,
      isLoading,
      isSavingBudget,
      loadInsights,
      budgetShake,
      month,
      overBudget,
      progress,
      router,
    ],
  );

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        testID="insights-list"
        data={isLoading || error ? [] : meals}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        ListEmptyComponent={
          !isLoading && !error && insights ? (
            <EmptyState
              testID="insights-empty"
              icon={<Icon name="receipt" size={32} color={COLORS.gray300} />}
              title="No scored meals this month"
              body="Scan a receipt to see spend, pace, and best-value meals."
            />
          ) : null
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            testID="insights-top-meal"
            style={styles.mealCard}
            onPress={() =>
              router.push({
                pathname: '/(tabs)/results',
                params: { receiptId: item.id },
              })
            }
          >
            <Text style={styles.mealName}>{item.restaurantName}</Text>
            <Text style={[styles.mealScore, { color: getScoreColor(item.caloriesPerDollar) }]}>
              {asNumber(item.caloriesPerDollar).toFixed(0)} cal/$, {formatCurrency(item.total)}
            </Text>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: THEME.spacing.md,
    paddingTop: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  backButton: {
    padding: THEME.spacing.sm,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  monthButton: {
    backgroundColor: COLORS.gray800,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
  },
  monthButtonOff: {
    opacity: 0.4,
  },
  monthButtonText: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  monthLabel: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
    flex: 1,
    textAlign: 'center',
  },
  sectionTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.lg,
    fontWeight: THEME.weight.semibold,
    paddingHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.md,
    marginBottom: THEME.spacing.sm,
  },
  input: {
    marginHorizontal: THEME.spacing.md,
    backgroundColor: COLORS.gray800,
    color: COLORS.white,
    borderRadius: THEME.borderRadius.md,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    fontSize: THEME.fonts.base,
  },
  saveButton: {
    marginHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.sm,
    backgroundColor: COLORS.primary,
    borderRadius: THEME.borderRadius.md,
    paddingVertical: THEME.spacing.sm,
    alignItems: 'center',
  },
  saveText: {
    color: COLORS.dark,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  spinner: {
    marginTop: THEME.spacing.lg,
  },
  statsRow: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
  },
  statBox: {
    flex: 1,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
  },
  statNumber: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxl,
    fontWeight: THEME.weight.bold,
    fontVariant: ['tabular-nums'],
    letterSpacing: THEME.tracking.tight,
  },
  statName: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    marginTop: THEME.spacing.xs,
  },
  progressTrack: {
    marginHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.md,
    height: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: THEME.spacing.sm,
    backgroundColor: COLORS.primary,
  },
  progressOver: {
    backgroundColor: COLORS.warning,
  },
  hint: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    paddingHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.sm,
  },
  body: {
    color: COLORS.gray200,
    fontSize: THEME.fonts.base,
    paddingHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.sm,
  },
  mealCard: {
    marginHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.sm,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    padding: THEME.spacing.md,
  },
  mealName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  mealScore: {
    marginTop: THEME.spacing.xs,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  errorState: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  errorText: {
    color: COLORS.danger,
    paddingHorizontal: THEME.spacing.md,
    marginTop: THEME.spacing.sm,
  },
  retryText: {
    color: COLORS.link,
    fontWeight: '600',
  },
});
