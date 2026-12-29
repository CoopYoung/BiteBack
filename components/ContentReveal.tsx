import { ReactNode, useEffect } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT, REVEAL_MS, useReduceMotion } from '@/lib/motion';

interface ContentRevealProps {
  visible: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Cross-fade real content in after a skeleton. Opacity only, no layout jump. */
export function ContentReveal({ visible, children, style }: ContentRevealProps) {
  const reduceMotion = useReduceMotion();
  const opacity = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    if (!visible) {
      opacity.set(0);
      return;
    }
    if (reduceMotion) {
      opacity.set(1);
      return;
    }
    opacity.set(withTiming(1, { duration: REVEAL_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
  }, [opacity, reduceMotion, visible]);

  const animated = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  if (!visible) return null;
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
