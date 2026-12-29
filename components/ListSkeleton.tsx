import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { COLORS, MOTION, THEME } from '@/constants/colors';
import { useReduceMotion } from '@/lib/motion';

interface ListSkeletonProps {
  rows?: number;
  testID?: string;
  accessibilityLabel?: string;
}

export function ListSkeleton({
  rows = 4,
  testID = 'list-skeleton',
  accessibilityLabel = 'Loading list',
}: ListSkeletonProps) {
  const reduceMotion = useReduceMotion();
  const pulse = useSharedValue(0.55);

  useEffect(() => {
    if (reduceMotion) {
      pulse.set(0.7);
      return;
    }
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: MOTION.skeletonMs, reduceMotion: ReduceMotion.System }),
          withTiming(0.55, { duration: MOTION.skeletonMs, reduceMotion: ReduceMotion.System }),
        ),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(pulse);
  }, [pulse, reduceMotion]);

  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.get() }));

  return (
    <View
      testID={testID}
      style={styles.list}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
    >
      {Array.from({ length: rows }, (_, index) => (
        <Animated.View key={index} style={[styles.row, pulseStyle]} testID={`${testID}-row`}>
          <View style={styles.lineWide} />
          <View style={styles.lineNarrow} />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  row: {
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  lineWide: {
    height: THEME.spacing.md,
    width: '70%',
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: COLORS.surfaceOverlay,
  },
  lineNarrow: {
    height: THEME.spacing.sm,
    width: '40%',
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: COLORS.surfaceOverlay,
  },
});
