import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import Animated, {
  ReduceMotion,
  useAnimatedProps,
  useAnimatedReaction,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GlossSheen } from '@/components/GlossSheen';
import { RollingDigits } from '@/components/RollingDigits';
import { COLORS, THEME } from '@/constants/colors';
import {
  bitterAccessibilityLabel,
  bitterBandColor,
  formatBitterConfidence,
  formatBitterScore,
  type BitterScore,
} from '@/lib/bitterScale';
import {
  DIAL_FILL_MS,
  EASE_OUT,
  SPRING_SETTLE,
  consumeFirstAppearance,
  isTestEnv,
  useReduceMotion,
} from '@/lib/motion';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface BitterScaleDialProps {
  score: BitterScore;
  testID?: string;
  size?: number;
  compact?: boolean;
}

const STROKE = 8;

/** Signature Bitter Scale ring: glossy arc, first-view spring fill, count-up. */
export function BitterScaleDial({
  score,
  testID = 'bitter-scale-dial',
  size = 148,
  compact = false,
}: BitterScaleDialProps) {
  const reduceMotion = useReduceMotion();
  const skip = reduceMotion || isTestEnv();
  const play = consumeFirstAppearance(`dial:${testID}`);
  const color = bitterBandColor(score.score);
  const radius = (size - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const target = Math.max(0, Math.min(100, score.score));
  const progress = useSharedValue(skip || !play ? target / 100 : 0);
  const bandOpacity = useSharedValue(skip || !play ? 1 : 0);
  const [shown, setShown] = useState(skip || !play ? target : 0);
  const label = bitterAccessibilityLabel(score);
  const gradientId = `${testID}-gloss`;

  useEffect(() => {
    if (skip || !play) {
      progress.set(target / 100);
      bandOpacity.set(1);
      setShown(target);
      return;
    }
    progress.set(0);
    bandOpacity.set(0);
    setShown(0);
    progress.set(
      withSpring(target / 100, { ...SPRING_SETTLE, duration: DIAL_FILL_MS, reduceMotion: ReduceMotion.System }),
    );
    bandOpacity.set(
      withDelay(280, withTiming(1, { duration: 180, easing: EASE_OUT, reduceMotion: ReduceMotion.System })),
    );
  }, [bandOpacity, play, progress, skip, target]);

  useAnimatedReaction(
    () => progress.get() * 100,
    (current, previous) => {
      if (current === previous) return;
      scheduleOnRN(setShown, current);
    },
    [progress],
  );

  const arcProps = useAnimatedProps(() => {
    const dash = circumference * Math.max(0, Math.min(1, progress.get()));
    return {
      strokeDasharray: `${dash} ${circumference}`,
    };
  });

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
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={COLORS.white} stopOpacity="0.55" />
              <Stop offset="0.45" stopColor={color} stopOpacity="1" />
              <Stop offset="1" stopColor={color} stopOpacity="0.85" />
            </LinearGradient>
          </Defs>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={COLORS.hairline}
            strokeWidth={STROKE}
            fill="none"
          />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={`url(#${gradientId})`}
            strokeWidth={STROKE}
            fill="none"
            strokeLinecap="round"
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            animatedProps={arcProps}
          />
        </Svg>
        <GlossSheen radius={size / 2} />
        <View style={styles.center} pointerEvents="none">
          <RollingDigits
            testID={`${testID}-score`}
            text={formatBitterScore(shown)}
            style={[styles.score, compact ? styles.scoreCompact : null, { color }]}
          />
        </View>
      </View>
      <Text testID={`${testID}-name`} style={styles.name}>
        Bitter Scale
      </Text>
      <Animated.Text
        testID={`${testID}-band`}
        style={[styles.band, { color, opacity: bandOpacity }]}
      >
        {score.bandLabel}
      </Animated.Text>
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
