import { ReactNode, useEffect, useRef } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT, ROW_MS, isTestEnv, useReduceMotion } from '@/lib/motion';

interface RowMotionProps {
  exiting?: boolean;
  onExited?: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Subtle exit for a list row the diner dismissed or deleted. Transform and opacity only. */
export function RowMotion({
  exiting = false,
  onExited,
  children,
  style,
  testID,
}: RowMotionProps) {
  const reduceMotion = useReduceMotion();
  const skip = reduceMotion || isTestEnv();
  const opacity = useSharedValue(1);
  const shift = useSharedValue(0);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  useEffect(() => {
    if (!exiting) {
      opacity.set(1);
      shift.set(0);
      return;
    }
    if (skip) {
      opacity.set(0);
      onExitedRef.current?.();
      return;
    }
    opacity.set(withTiming(0, { duration: ROW_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    shift.set(withTiming(12, { duration: ROW_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    const done = setTimeout(() => onExitedRef.current?.(), ROW_MS);
    return () => clearTimeout(done);
  }, [exiting, opacity, shift, skip]);

  const animated = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateX: shift.get() }],
  }));

  return (
    <Animated.View
      testID={testID}
      style={[style, animated]}
      pointerEvents={exiting ? 'none' : 'auto'}
      accessibilityElementsHidden={exiting}
      importantForAccessibility={exiting ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </Animated.View>
  );
}
