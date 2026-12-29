import { StyleSheet, Text, View } from 'react-native';
import { BitterScaleDial } from '@/components/BitterScaleDial';
import { COLORS, THEME } from '@/constants/colors';
import {
  bitterAccessibilityLabel,
  bitterBandColor,
  formatBitterConfidence,
  formatBitterScore,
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

  if (hero) {
    return <BitterScaleDial score={score} testID={testID} />;
  }

  const color = bitterBandColor(score.score);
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
        { borderColor: color },
      ]}
    >
      <Text
        testID={`${testID}-score`}
        style={[styles.score, { color }]}
      >
        {formatBitterScore(score.score)}
      </Text>
      <View style={styles.copy}>
        <Text testID={`${testID}-name`} style={styles.name}>
          Bitter Scale
        </Text>
        <Text testID={`${testID}-band`} style={[styles.band, { color }]}>
          {score.bandLabel}
        </Text>
        {compact ? null : (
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
        const width = value == null ? 0 : Math.max(0, Math.min(100, value));
        return (
          <View key={row.key} style={styles.breakdownRow}>
            <View style={styles.breakdownHead}>
              <Text style={styles.breakdownLabel}>{row.label}</Text>
              <Text testID={`${testID}-${row.key}`} style={styles.breakdownValue}>
                {value == null ? 'No data' : formatBitterScore(value)}
              </Text>
            </View>
            <View style={styles.track}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${width}%`,
                    backgroundColor: value == null ? COLORS.gray700 : bitterBandColor(value),
                  },
                ]}
              />
            </View>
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
    backgroundColor: COLORS.surface,
  },
  compact: {
    paddingVertical: THEME.spacing.xs,
    paddingHorizontal: THEME.spacing.sm,
  },
  neutral: {
    borderColor: COLORS.hairline,
  },
  score: {
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.tight,
    fontVariant: ['tabular-nums'],
  },
  copy: {
    flexShrink: 1,
    gap: THEME.spacing.xs,
  },
  name: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  band: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
  },
  bandMuted: {
    color: COLORS.gray300,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  confidence: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
  },
  breakdown: {
    alignSelf: 'stretch',
    gap: THEME.spacing.sm,
  },
  breakdownRow: {
    gap: THEME.spacing.xs,
  },
  breakdownHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: THEME.spacing.md,
  },
  breakdownLabel: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
  },
  breakdownValue: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.semibold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  track: {
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.hairline,
    overflow: 'hidden',
  },
  fill: {
    height: 4,
    borderRadius: 2,
  },
});
