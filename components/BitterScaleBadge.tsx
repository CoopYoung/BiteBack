import { StyleSheet, Text, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import {
  bitterAccessibilityLabel,
  bitterBandColor,
  formatBitterConfidence,
  formatBitterScore,
  isStandoutBitterBand,
  type BitterScore,
} from '@/lib/bitterScale';

interface BitterScaleBadgeProps {
  score: BitterScore | null;
  testID?: string;
  compact?: boolean;
  hero?: boolean;
}

export function BitterScaleBadge({
  score,
  testID = 'bitter-scale-badge',
  compact = false,
  hero = false,
}: BitterScaleBadgeProps) {
  if (!score) return null;

  const standout = isStandoutBitterBand(score.band);
  const color = standout ? bitterBandColor(score.score) : COLORS.white;
  const label = bitterAccessibilityLabel(score);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[
        styles.badge,
        compact && styles.compact,
        hero && styles.hero,
        standout ? { borderColor: color } : styles.neutral,
      ]}
    >
      <Text
        testID={`${testID}-score`}
        style={[styles.score, hero && styles.heroScore, { color }]}
      >
        {formatBitterScore(score.score)}
      </Text>
      <View style={[styles.copy, hero && styles.heroCopy]}>
        <Text testID={`${testID}-name`} style={styles.name}>
          Bitter Scale
        </Text>
        {standout || !compact || hero ? (
          <Text testID={`${testID}-band`} style={[styles.band, hero && styles.heroBand]}>
            {score.bandLabel}
          </Text>
        ) : (
          <Text testID={`${testID}-band`} style={styles.bandMuted}>
            {score.bandLabel}
          </Text>
        )}
        {compact && !hero ? null : (
          <Text testID={`${testID}-confidence`} style={styles.confidence}>
            {formatBitterConfidence(score.confidence)}
          </Text>
        )}
      </View>
    </View>
  );
}

interface BitterScaleBreakdownProps {
  score: BitterScore;
  testID?: string;
}

const BREAKDOWN_ROWS: { key: keyof BitterScore['components']; label: string }[] = [
  { key: 'value', label: 'Value' },
  { key: 'taste', label: 'Taste' },
  { key: 'quality', label: 'Quality' },
  { key: 'portion', label: 'Portion' },
  { key: 'wouldOrderAgain', label: 'Would order again' },
  { key: 'consistency', label: 'Consistency' },
];

export function BitterScaleBreakdown({
  score,
  testID = 'bitter-scale-breakdown',
}: BitterScaleBreakdownProps) {
  return (
    <View testID={testID} style={styles.breakdown}>
      {BREAKDOWN_ROWS.map((row) => {
        const value = score.components[row.key];
        return (
          <View key={row.key} style={styles.breakdownRow}>
            <Text style={styles.breakdownLabel}>{row.label}</Text>
            <Text testID={`${testID}-${row.key}`} style={styles.breakdownValue}>
              {value == null ? 'No data' : formatBitterScore(value)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    borderWidth: 1,
    borderRadius: THEME.borderRadius.md,
    paddingVertical: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    backgroundColor: COLORS.gray800,
  },
  compact: {
    paddingVertical: THEME.spacing.xs,
    paddingHorizontal: THEME.spacing.sm,
  },
  hero: {
    alignSelf: 'stretch',
    flexDirection: 'column',
    alignItems: 'center',
    borderWidth: 0,
    backgroundColor: 'transparent',
    paddingVertical: 0,
    paddingHorizontal: 0,
    gap: THEME.spacing.sm,
  },
  heroScore: {
    fontSize: THEME.fonts.xxxl,
  },
  heroCopy: {
    alignItems: 'center',
  },
  heroBand: {
    fontSize: THEME.fonts.xl,
  },
  neutral: {
    borderColor: COLORS.gray700,
  },
  score: {
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  copy: {
    flexShrink: 1,
    gap: THEME.spacing.xs,
  },
  name: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  band: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '700',
  },
  bandMuted: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
  },
  confidence: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  breakdown: {
    gap: THEME.spacing.sm,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: THEME.spacing.md,
  },
  breakdownLabel: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.sm,
  },
  breakdownValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
});
