import { useEffect } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { COLORS } from '@/constants/colors';
import { EASE_OUT, consumeFirstAppearance, useReduceMotion } from '@/lib/motion';

interface GrowBarProps {
  progress: number;
  color?: string;
  testID?: string;
  appearanceKey: string;
  style?: ViewStyle;
  over?: boolean;
}

/** Absolute fill that grows from 0 on first view. Width stays on a childless bar. */
export function GrowBar({
  progress,
  color = COLORS.primary,
  testID,
  appearanceKey,
  style,
  over = false,
}: GrowBarProps) {
  const reduceMotion = useReduceMotion();
  const play = consumeFirstAppearance(appearanceKey);
  const amount = useSharedValue(play && !reduceMotion ? 0 : progress);

  useEffect(() => {
    if (reduceMotion || !play) {
      amount.set(progress);
      return;
    }
    amount.set(0);
    amount.set(withTiming(progress, { duration: 420, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
  }, [amount, play, progress, reduceMotion]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${Math.max(0, Math.min(1, amount.get())) * 100}%`,
  }));

  return (
    <View testID={testID} style={[styles.track, style]}>
      <Animated.View
        style={[styles.fill, { backgroundColor: over ? COLORS.danger : color }, fillStyle]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.hairline,
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 4,
  },
});
