import { ReactNode, useEffect } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT, SHAKE_MS, hapticError, useReduceMotion } from '@/lib/motion';

interface ErrorShakeProps {
  trigger: number;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Short horizontal shake plus error haptic when `trigger` increments. */
export function ErrorShake({ trigger, children, style }: ErrorShakeProps) {
  const reduceMotion = useReduceMotion();
  const x = useSharedValue(0);

  useEffect(() => {
    if (trigger <= 0) return;
    hapticError();
    if (reduceMotion) {
      x.set(0);
      return;
    }
    const step = SHAKE_MS / 4;
    x.set(
      withSequence(
        withTiming(-6, { duration: step, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
        withTiming(6, { duration: step, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
        withTiming(-3, { duration: step, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
        withTiming(0, { duration: step, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
      ),
    );
  }, [reduceMotion, trigger, x]);

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
  }));

  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
