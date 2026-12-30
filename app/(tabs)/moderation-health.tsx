import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { GrowBar } from '@/components/GrowBar';
import { Icon } from '@/components/Icon';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SegmentedControl } from '@/components/SegmentedControl';
import { StatTile } from '@/components/StatTile';
import { fetchIsModerator, fetchOpsHealth } from '@/lib/api';
import {
  OPS_HEALTH_PERIODS,
  formatOpsHealthWhen,
  opsHealthMaxCount,
  opsHealthPeriodLabel,
  opsHealthScanTotal,
} from '@/lib/opsHealth';
import type { OpsHealth, OpsHealthPeriod } from '@/types';
import { COLORS, THEME } from '@/constants/colors';

type HealthRow =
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

  const requestId = useRef(0);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setIsLoading(true);
    setError(null);
    try {
      const moderator = await fetchIsModerator();
      if (current !== requestId.current) return;
      setAllowed(moderator);
      if (!moderator) {
        setHealth(null);
        setError('Moderator access required');
        return;
      }
      const nextHealth = await fetchOpsHealth(period);
      if (current !== requestId.current) return;
      setHealth(nextHealth);
    } catch {
      if (current !== requestId.current) return;
      setHealth(null);
      setError('Could not load app health');
    } finally {
      if (current === requestId.current) setIsLoading(false);
    }
  }, [period]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        requestId.current += 1;
      };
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
      <Card testID={`ops-health-${item.key}`}>
        <View accessible accessibilityLabel={`${item.title}, ${item.detail}`} style={styles.barBody}>
          <Text style={styles.barTitle}>{item.title}</Text>
          <GrowBar
            progress={item.max <= 0 || item.count <= 0 ? 0 : Math.max(0.08, item.count / item.max)}
            appearanceKey={`ops-health-bar-${item.key}`}
            color={COLORS.white}
          />
          <Text style={styles.barDetail}>{item.detail}</Text>
        </View>
      </Card>
    );
  };

  const scanCap = health ? `${health.global_scans_today} of ${health.global_scan_cap}` : '';

  return (
    <Screen testID="ops-health-screen">
      <ScreenHeader
        title="App health"
        onBack={() => router.back()}
        backTestID="ops-health-back"
      />
      {allowed ? (
        <View style={styles.periods}>
        <SegmentedControl
          testID="ops-health-period"
          value={opsHealthPeriodLabel(period)}
          onChange={(label) => {
            setPeriod(label === '24h' ? 1 : label === '30d' ? 30 : 7);
          }}
          options={OPS_HEALTH_PERIODS.map((days) => ({
            id: opsHealthPeriodLabel(days),
            label: opsHealthPeriodLabel(days),
            testID: `ops-health-period-${opsHealthPeriodLabel(days)}`,
            accessibilityLabel: `Show last ${opsHealthPeriodLabel(days)}`,
          }))}
        />
        </View>
      ) : null}
      {isLoading ? (
        <ActivityIndicator
          testID="ops-health-loading"
          accessibilityLabel="Loading app health"
          accessibilityRole="progressbar"
          size="large"
          color={COLORS.white}
          style={styles.loader}
        />
      ) : error || !allowed ? (
        <EmptyState
          testID="ops-health-error"
          icon={<Icon name="settings" size={32} color={COLORS.textMuted} />}
          title={error ?? 'Moderator access required'}
          body={
            error === 'Moderator access required'
              ? 'Only moderators and admins can view app health.'
              : 'Retry to load operations counts.'
          }
          ctaLabel={error === 'Moderator access required' ? undefined : 'Retry'}
          onCtaPress={error === 'Moderator access required' ? undefined : () => void load()}
          ctaTestID="ops-health-retry"
        />
      ) : !health || rows.length === 0 ? (
        <EmptyState
          testID="ops-health-empty"
          icon={<Icon name="leaderboard" size={32} color={COLORS.textMuted} />}
          title="No health data"
          body="Counts will appear after the next cleanup or scan."
        />
      ) : (
        <FlatList
          testID="ops-health-list"
          data={rows}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.header}>
              <Card padded={false} testID="ops-health-global-cap">
                <View style={styles.statsGrid}>
                  <StatTile grouped value={scanCap} label="Scan cap today" />
                  <View style={styles.statsDivider} />
                  <StatTile grouped value={String(health.open_reports)} label="Open reports" />
                  <View style={styles.statsDivider} />
                  <StatTile grouped value={String(health.pending_appeals)} label="Appeals" />
                </View>
                <View style={styles.statsGrid}>
                  <StatTile
                    grouped
                    value={`$${health.estimated_scan_cost_usd.toFixed(4)}`}
                    label="Scan cost"
                  />
                  <View style={styles.statsDivider} />
                  <StatTile grouped value={String(health.scan_total_tokens)} label="Scan tokens" />
                </View>
              </Card>
              <Card padded={false} testID="ops-health-precheck">
                <View style={styles.statsGrid}>
                  <StatTile grouped value={String(health.precheck_warned)} label="Photo warnings" />
                  <View style={styles.statsDivider} />
                  <StatTile grouped value={String(health.precheck_retaken)} label="Retakes saved" />
                  <View style={styles.statsDivider} />
                  <StatTile grouped value={String(health.precheck_overridden)} label="Used anyway" />
                </View>
              </Card>
              <Card>
                <Text style={styles.cleanupLabel}>Error cleanup</Text>
                <Text style={styles.cleanupValue}>
                  {formatOpsHealthWhen(health.last_cleanup_app_errors)}
                </Text>
                <Text style={styles.cleanupLabel}>Notification cleanup</Text>
                <Text style={styles.cleanupValue}>
                  {formatOpsHealthWhen(health.last_cleanup_read_notifications)}
                </Text>
                <Text style={styles.cleanupLabel}>Score refresh</Text>
                <Text style={styles.cleanupValue} testID="ops-health-score-refresh">
                  {formatOpsHealthWhen(health.last_refresh_bitter_scores)}
                  {health.score_refresh_stale ? ' · stale' : ''}
                </Text>
              </Card>
            </View>
          }
          renderItem={renderItem}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  periods: {
    paddingBottom: THEME.spacing.sm,
  },
  loader: {
    marginTop: THEME.spacing.xl,
  },
  list: {
    paddingBottom: THEME.spacing.lg,
    gap: THEME.spacing.sm,
  },
  header: {
    gap: THEME.spacing.sm,
    marginBottom: THEME.spacing.sm,
  },
  statsGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  statsDivider: {
    width: 1,
    backgroundColor: COLORS.hairline,
    marginVertical: THEME.spacing.sm,
  },
  cleanupLabel: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  cleanupValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
    marginBottom: THEME.spacing.sm,
    fontVariant: ['tabular-nums'],
  },
  barBody: {
    gap: THEME.spacing.xs,
    minHeight: THEME.minTouch,
  },
  barTitle: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  barDetail: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
  },
});
