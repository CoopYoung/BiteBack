import { StyleSheet, Text, View } from 'react-native';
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
}

export function BitterScaleBadge({
  score,
  testID = 'bitter-scale-badge',
  compact = false,
}: BitterScaleBadgeProps) {
  if (!score) return null;

  const color = bitterBandColor(score.score);
  const label = bitterAccessibilityLabel(score);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={[styles.badge, compact && styles.compact, { borderColor: color }]}
    >
      <Text testID={`${testID}-score`} style={[styles.score, { color }]}>
        {formatBitterScore(score.score)}
      </Text>
      <View style={styles.copy}>
        <Text testID={`${testID}-band`} style={styles.band}>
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
  score: {
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
  },
  copy: {
    flexShrink: 1,
    gap: THEME.spacing.xs,
  },
  band: {
    color: COLORS.white,
    fontSize: THEME.fonts.sm,
    fontWeight: '700',
  },
  confidence: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.xs,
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
  },
});
