import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { COLORS, THEME } from '@/constants/colors';
import {
  bitterAccessibilityLabel,
  bitterBandColor,
  formatBitterConfidence,
  formatBitterScore,
  isStandoutBitterBand,
  type BitterScore,
} from '@/lib/bitterScale';

interface BitterScaleDialProps {
  score: BitterScore;
  testID?: string;
  size?: number;
  compact?: boolean;
}

const STROKE = 8;

/** Signature Bitter Scale ring: score, band label, and confidence. */
export function BitterScaleDial({
  score,
  testID = 'bitter-scale-dial',
  size = 148,
  compact = false,
}: BitterScaleDialProps) {
  const standout = isStandoutBitterBand(score.band);
  const color = standout ? bitterBandColor(score.score) : COLORS.white;
  const radius = (size - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(100, score.score)) / 100;
  const dash = circumference * progress;
  const label = bitterAccessibilityLabel(score);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={label}
      style={styles.wrap}
    >
      <View style={[styles.ring, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={COLORS.hairline}
            strokeWidth={STROKE}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={color}
            strokeWidth={STROKE}
            fill="none"
            strokeDasharray={`${dash} ${circumference}`}
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <View style={styles.center} pointerEvents="none">
          <Text
            testID={`${testID}-score`}
            style={[styles.score, compact ? styles.scoreCompact : null, { color }]}
          >
            {formatBitterScore(score.score)}
          </Text>
        </View>
      </View>
      <Text testID={`${testID}-name`} style={styles.name}>
        Bitter Scale
      </Text>
      <Text testID={`${testID}-band`} style={[styles.band, standout ? { color } : null]}>
        {score.bandLabel}
      </Text>
      {compact ? null : (
        <Text testID={`${testID}-confidence`} style={styles.confidence}>
          {formatBitterConfidence(score.confidence)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: THEME.spacing.xs,
  },
  ring: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  score: {
    color: COLORS.white,
    fontSize: THEME.fonts.xxxl,
    fontWeight: THEME.weight.bold,
    letterSpacing: THEME.tracking.display,
    fontVariant: ['tabular-nums'],
  },
  scoreCompact: {
    fontSize: THEME.fonts.xxl,
  },
  name: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  band: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: THEME.weight.semibold,
  },
  confidence: {
    color: COLORS.textMuted,
    fontSize: THEME.fonts.sm,
  },
});
