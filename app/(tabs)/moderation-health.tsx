import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { EmptyState } from '@/components/EmptyState';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { fetchIsModerator, fetchOpsHealth } from '@/lib/api';
import {
  OPS_HEALTH_PERIODS,
  formatOpsHealthWhen,
  opsHealthBarWidth,
  opsHealthMaxCount,
  opsHealthPeriodLabel,
  opsHealthScanTotal,
} from '@/lib/opsHealth';
import type { OpsHealth, OpsHealthPeriod } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

type HealthRow =
  | { key: string; kind: 'stat'; title: string; value: string }
  | { key: string; kind: 'bar'; title: string; count: number; max: number; detail: string }
  | { key: string; kind: 'error'; title: string; count: number }
  | {
      key: string;
      kind: 'queue';
      title: string;
      count: number;
      href: '/(tabs)/moderation' | '/(tabs)/moderation-appeals' | '/(tabs)/moderation-log';
    };

export default function ModerationHealthScreen() {
  const router = useRouter();
  const [allowed, setAllowed] = useState(false);
  const [period, setPeriod] = useState<OpsHealthPeriod>(7);
  const [health, setHealth] = useState<OpsHealth | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const moderator = await fetchIsModerator();
      setAllowed(moderator);
      if (!moderator) {
        setHealth(null);
        setError('Moderator access required');
        return;
      }
      setHealth(await fetchOpsHealth(period));
    } catch {
      setHealth(null);
      setError('Could not load app health');
    } finally {
      setIsLoading(false);
    }
  }, [period]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const rows = useMemo<HealthRow[]>(() => {
    if (!health) return [];
    const errorMax = opsHealthMaxCount(health.errors_by_day);
    const scanMax = health.scans_by_day.reduce(
      (max, row) => Math.max(max, opsHealthScanTotal(row)),
      0,
    );
    const exportMax = opsHealthMaxCount(health.exports_by_day);
    const next: HealthRow[] = [
      {
        key: 'global-cap',
        kind: 'stat',
        title: 'Scan cap today',
        value: `${health.global_scans_today} of ${health.global_scan_cap}`,
      },
      {
        key: 'cleanup-errors',
        kind: 'stat',
        title: 'Error cleanup',
        value: formatOpsHealthWhen(health.last_cleanup_app_errors),
      },
      {
        key: 'cleanup-notifications',
        kind: 'stat',
        title: 'Notification cleanup',
        value: formatOpsHealthWhen(health.last_cleanup_read_notifications),
      },
      {
        key: 'queue-reports',
        kind: 'queue',
        title: 'Open reports',
        count: health.open_reports,
        href: '/(tabs)/moderation',
      },
      {
        key: 'queue-appeals',
        kind: 'queue',
        title: 'Pending appeals',
        count: health.pending_appeals,
        href: '/(tabs)/moderation-appeals',
      },
      {
        key: 'queue-flags',
        kind: 'queue',
        title: 'Score burst flags',
        count: health.pending_score_flags,
        href: '/(tabs)/moderation',
      },
      {
        key: 'queue-hidden',
        kind: 'queue',
        title: 'Hidden items',
        count: health.auto_hidden_items,
        href: '/(tabs)/moderation-log',
      },
    ];
    for (const day of health.errors_by_day) {
      next.push({
        key: `errors-${day.day}`,
        kind: 'bar',
        title: `Errors ${day.day}`,
        count: day.count,
        max: errorMax,
        detail: `${day.count} errors`,
      });
    }
    for (const item of health.top_errors) {
      next.push({
        key: `fingerprint-${item.fingerprint}`,
        kind: 'error',
        title: item.message || 'Unknown error',
        count: item.count,
      });
    }
    for (const day of health.scans_by_day) {
      next.push({
        key: `scans-${day.day}`,
        kind: 'bar',
        title: `Scans ${day.day}`,
        count: opsHealthScanTotal(day),
        max: scanMax,
        detail: `${day.fresh_scans} fresh, ${day.cached_scans} cached, ${day.refunded_scans} refunded, ${day.users_at_limit} at limit`,
      });
    }
    for (const day of health.exports_by_day) {
      next.push({
        key: `exports-${day.day}`,
        kind: 'bar',
        title: `Exports ${day.day}`,
        count: day.count,
        max: exportMax,
        detail: `${day.count} exports`,
      });
    }
    return next;
  }, [health]);

  const renderItem = ({ item }: { item: HealthRow }) => {
    if (item.kind === 'queue') {
      return (
        <ListRow
          testID={`ops-health-${item.key}`}
          title={item.title}
          subtitle={`${item.count}`}
          accessibilityLabel={`${item.title}, ${item.count}`}
          onPress={() => router.push(item.href)}
        />
      );
    }
    if (item.kind === 'stat') {
      return (
        <ListRow
          testID={`ops-health-${item.key}`}
          title={item.title}
          subtitle={item.value}
          accessibilityLabel={`${item.title}, ${item.value}`}
          showChevron={false}
        />
      );
    }
    if (item.kind === 'error') {
      return (
        <ListRow
          testID={`ops-health-${item.key}`}
          title={item.title}
          subtitle={`${item.count}`}
          accessibilityLabel={`${item.title}, ${item.count} reports`}
          showChevron={false}
        />
      );
    }
    return (
      <View
        testID={`ops-health-${item.key}`}
        style={styles.barRow}
        accessible
        accessibilityLabel={`${item.title}, ${item.detail}`}
      >
        <Text style={styles.barTitle}>{item.title}</Text>
        <View style={styles.barTrack}>
          <View style={[styles.barFill, { width: opsHealthBarWidth(item.count, item.max) }]} />
        </View>
        <Text style={styles.barDetail}>{item.detail}</Text>
      </View>
    );
  };

  return (
    <Screen testID="ops-health-screen">
      <ScreenHeader
        title="App health"
        onBack={() => router.back()}
        backTestID="ops-health-back"
      />
      {allowed ? (
        <View style={styles.periods}>
          {OPS_HEALTH_PERIODS.map((days) => (
            <Pressable
              key={days}
              testID={`ops-health-period-${opsHealthPeriodLabel(days)}`}
              onPress={() => setPeriod(days)}
              accessibilityRole="button"
              accessibilityLabel={`Show last ${opsHealthPeriodLabel(days)}`}
              accessibilityState={{ selected: period === days }}
              style={[styles.period, period === days ? styles.periodSelected : null]}
            >
              <Text style={styles.periodText}>{opsHealthPeriodLabel(days)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {isLoading ? (
        <ActivityIndicator
          testID="ops-health-loading"
          size="large"
          color={COLORS.primary}
          style={styles.loader}
        />
      ) : error || !allowed ? (
        <EmptyState
          testID="ops-health-error"
          icon={<Icon name="settings" size={32} color={COLORS.gray400} />}
          title={error ?? 'Moderator access required'}
          body="Retry to load operations counts."
          ctaLabel="Retry"
          onCtaPress={() => void load()}
          ctaTestID="ops-health-retry"
        />
      ) : !health || rows.length === 0 ? (
        <EmptyState
          testID="ops-health-empty"
          icon={<Icon name="leaderboard" size={32} color={COLORS.gray400} />}
          title="No health data"
          body="Counts will appear after the next cleanup or scan."
        />
      ) : (
        <FlatList
          testID="ops-health-list"
          data={rows}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.list}
          renderItem={renderItem}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  periods: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
    paddingBottom: THEME.spacing.sm,
  },
  period: {
    minHeight: THEME.minTouch,
    minWidth: THEME.minTouch,
    paddingHorizontal: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    backgroundColor: COLORS.gray800,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.gray700,
  },
  periodText: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  list: {
    paddingBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  barRow: {
    minHeight: THEME.minTouch,
    backgroundColor: COLORS.gray800,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.xs,
  },
  barTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: '600',
  },
  barTrack: {
    height: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: COLORS.gray700,
    overflow: 'hidden',
  },
  barFill: {
    height: THEME.spacing.sm,
    backgroundColor: COLORS.primary,
  },
  barDetail: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
});
