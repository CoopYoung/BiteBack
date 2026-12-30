import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassSurface } from '@/components/GlassSurface';
import { Icon } from '@/components/Icon';
import { PressableScale } from '@/components/PressableScale';
import { COLORS, THEME } from '@/constants/colors';
import {
  cityProgressCopy,
  type CityProgress,
  type EditorPick,
  type FallbackCity,
} from '@/lib/coldStart';
import type { ShareMeal } from '@/lib/shareCard';

interface CityColdStartProps {
  progress: CityProgress;
  meals?: ShareMeal[];
  streak?: number | null;
  testID?: string;
  embedded?: boolean;
  onScan: () => void;
  onInvite: () => void;
  onOpenCity?: (city: string) => void;
  onOpenLeaderboard?: (scope: 'country' | 'global') => void;
  onShowGlobal?: () => void;
}

export function CityColdStart({
  progress,
  meals = [],
  streak = null,
  testID = 'city-cold-start',
  embedded = false,
  onScan,
  onInvite,
  onOpenCity,
  onOpenLeaderboard,
  onShowGlobal,
}: CityColdStartProps) {
  const copy = cityProgressCopy(progress);

  return (
    <View testID={testID} style={[styles.wrap, embedded && styles.embedded]}>
      <GlassSurface testID={`${testID}-glass`} style={styles.glass}>
        <Text testID={`${testID}-title`} style={styles.title} accessibilityRole="header">
          {copy.title}
        </Text>
        <Text testID={`${testID}-body`} style={styles.body}>
          {copy.body}
        </Text>
        <View style={styles.metrics}>
          <Metric
            testID={`${testID}-scans`}
            label="Backed scans"
            value={
              !progress.goAvoidUnlocked && progress.scansNeeded === 0
                ? `${progress.backedScanCount} backed`
                : `${progress.backedScanCount} / ${progress.backedScanCount + progress.scansNeeded}`
            }
          />
          <Metric
            testID={`${testID}-diners`}
            label="Diners"
            value={
              !progress.goAvoidUnlocked && progress.dinersNeeded === 0
                ? `${progress.dinerCount} diners`
                : `${progress.dinerCount} / ${progress.dinerCount + progress.dinersNeeded}`
            }
          />
        </View>
        {progress.unbackedScanCount > 0 ? (
          <Text testID={`${testID}-unbacked`} style={styles.note}>
            {progress.unbackedScanCount === 1
              ? '1 unbacked scan is listed in the city total and does not count toward unlock.'
              : `${progress.unbackedScanCount} unbacked scans are listed in the city total and do not count toward unlock.`}
          </Text>
        ) : null}
        <Text testID={`${testID}-unlock`} style={styles.note}>
          {progress.goAvoidUnlocked
            ? 'Go now and Avoid are open for this city.'
            : 'Go now, Avoid, and restaurant ranks stay closed until one restaurant meets those floors.'}
        </Text>
        <PressableScale
          testID={`${testID}-scan`}
          accessibilityRole="button"
          accessibilityLabel="Scan a receipt"
          style={styles.primary}
          onPress={onScan}
        >
          <Text style={styles.primaryText}>Scan a receipt</Text>
        </PressableScale>
        <PressableScale
          testID={`${testID}-invite`}
          accessibilityRole="button"
          accessibilityLabel="Share an invite"
          style={styles.secondary}
          onPress={onInvite}
        >
          <Text style={styles.secondaryText}>Share invite</Text>
        </PressableScale>
      </GlassSurface>

      {progress.editorPicks.length > 0 ? (
        <View testID={`${testID}-editors`} style={styles.block}>
          <Text style={styles.section} accessibilityRole="header">
            {"Editor's picks"}
          </Text>
          <Text style={styles.note}>
            Moderator notes for this city. These are not crowd scores.
          </Text>
          {progress.editorPicks.map((pick) => (
            <EditorPickRow key={pick.id} pick={pick} testID={`${testID}-editor-${pick.id}`} />
          ))}
        </View>
      ) : null}

      {progress.fallbackCities.length > 0 ? (
        <View testID={`${testID}-fallbacks`} style={styles.block}>
          <Text style={styles.section} accessibilityRole="header">
            Cities with more scans
          </Text>
          <Text style={styles.note}>
            {progress.country ? 'Same country, ranked' : 'All countries, ranked'} by backed scan volume. Each city shows its own scores.
          </Text>
          {progress.fallbackCities.map((city) => (
            <FallbackRow
              key={city.cityKey}
              city={city}
              testID={`${testID}-fallback-${city.cityKey}`}
              onPress={onOpenCity}
            />
          ))}
        </View>
      ) : null}

      <View style={styles.block}>
        <Text style={styles.section} accessibilityRole="header">
          Wider boards
        </Text>
        <Pressable
          testID={`${testID}-country`}
          accessibilityRole="button"
          accessibilityLabel="Open country leaderboard"
          style={styles.linkRow}
          onPress={() => onOpenLeaderboard?.('country')}
        >
          <Text style={styles.linkText}>Country leaderboard</Text>
        </Pressable>
        <Pressable
          testID={`${testID}-global`}
          accessibilityRole="button"
          accessibilityLabel="Open global leaderboard"
          style={styles.linkRow}
          onPress={() => onOpenLeaderboard?.('global')}
        >
          <Text style={styles.linkText}>Global leaderboard</Text>
        </Pressable>
        {onShowGlobal ? (
          <Pressable
            testID={`${testID}-global-picks`}
            accessibilityRole="button"
            accessibilityLabel="Show global picks"
            style={styles.linkRow}
            onPress={onShowGlobal}
          >
            <Text style={styles.linkText}>Show global picks</Text>
          </Pressable>
        ) : null}
      </View>

      {meals.length > 0 || (streak != null && streak > 0) ? (
        <View testID={`${testID}-own`} style={styles.block}>
          <Text style={styles.section} accessibilityRole="header">
            Your stats
          </Text>
          {streak != null && streak > 0 ? (
            <Text testID={`${testID}-streak`} style={styles.note}>
              Current streak: {streak} {streak === 1 ? 'day' : 'days'}
            </Text>
          ) : null}
          {meals.map((meal) => (
            <Text key={meal.id} testID={`${testID}-meal`} style={styles.meal}>
              {meal.restaurantName} · {Math.round(meal.score)} cal/$
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Metric({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID: string;
}) {
  return (
    <View style={styles.metric} accessible accessibilityLabel={`${label} ${value}`}>
      <Text style={styles.metricValue} testID={testID}>
        {value}
      </Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

function FallbackRow({
  city,
  testID,
  onPress,
}: {
  city: FallbackCity;
  testID: string;
  onPress?: (city: string) => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`Open ${city.city}`}
      style={styles.linkRow}
      onPress={() => onPress?.(city.city)}
    >
      <Icon name="map" size={20} color={COLORS.gray400} />
      <View style={styles.fallbackCopy}>
        <Text style={styles.linkText}>{city.city}</Text>
        <Text style={styles.note}>
          {city.scanCount} backed {city.scanCount === 1 ? 'scan' : 'scans'} · {city.dinerCount}{' '}
          {city.dinerCount === 1 ? 'diner' : 'diners'}
        </Text>
      </View>
    </Pressable>
  );
}

function EditorPickRow({ pick, testID }: { pick: EditorPick; testID: string }) {
  return (
    <View
      testID={testID}
      style={styles.pick}
      accessible
      accessibilityLabel={`Editor pick ${pick.restaurantName}. ${pick.note}`}
    >
      <Text style={styles.pickLabel}>{"Editor's pick"}</Text>
      <Text style={styles.pickName}>{pick.restaurantName}</Text>
      <Text style={styles.note}>{pick.note}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: THEME.spacing.md,
    paddingHorizontal: THEME.pagePadding,
    paddingBottom: THEME.spacing.md,
  },
  embedded: {
    paddingHorizontal: 0,
  },
  glass: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.lg,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
  },
  metrics: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
  },
  metric: {
    flex: 1,
    minHeight: THEME.minTouch,
    padding: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.surfaceRaised,
    gap: THEME.spacing.xs,
  },
  metricValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
  },
  note: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
  },
  primary: {
    minHeight: THEME.minTouch,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  primaryText: {
    color: COLORS.onAccent,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  secondary: {
    minHeight: THEME.minTouch,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.md,
  },
  secondaryText: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  block: {
    gap: THEME.spacing.sm,
  },
  section: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  linkRow: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: COLORS.surface,
  },
  linkText: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.medium,
  },
  fallbackCopy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  pick: {
    gap: THEME.spacing.xs,
    paddingVertical: THEME.spacing.sm,
  },
  pickLabel: {
    color: COLORS.primary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  pickName: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  meal: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.base,
  },
});
