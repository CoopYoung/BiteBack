import { ReactNode, useEffect } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT, consumeFirstAppearance, staggerDelay, useReduceMotion } from '@/lib/motion';

interface StaggeredEntranceProps {
  index: number;
  appearanceKey: string;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** First-mount stagger. Later visits render in place. Transform + opacity only. */
export function StaggeredEntrance({
  index,
  appearanceKey,
  children,
  style,
}: StaggeredEntranceProps) {
  const reduceMotion = useReduceMotion();
  const play = consumeFirstAppearance(`${appearanceKey}:${index}`);
  const opacity = useSharedValue(play && !reduceMotion ? 0 : 1);
  const rise = useSharedValue(play && !reduceMotion ? 8 : 0);

  useEffect(() => {
    if (!play || reduceMotion) {
      opacity.set(1);
      rise.set(0);
      return;
    }
    const delay = staggerDelay(index);
    opacity.set(
      withDelay(delay, withTiming(1, { duration: 220, easing: EASE_OUT, reduceMotion: ReduceMotion.System })),
    );
    rise.set(
      withDelay(delay, withTiming(0, { duration: 220, easing: EASE_OUT, reduceMotion: ReduceMotion.System })),
    );
  }, [index, opacity, play, reduceMotion, rise]);

  const animated = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: rise.get() }],
  }));

  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}
