import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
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
  const pulse = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(0.7);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.55, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);

  return (
    <View
      testID={testID}
      style={styles.list}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
    >
      {Array.from({ length: rows }, (_, index) => (
        <Animated.View key={index} style={[styles.row, { opacity: pulse }]} testID={`${testID}-row`}>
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
