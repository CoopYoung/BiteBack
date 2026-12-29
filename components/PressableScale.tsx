import { ReactNode, useState } from 'react';
import { Pressable, PressableProps, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  EASE_OUT,
  PRESS_IN_MS,
  PRESS_OUT_MS,
  PRESS_SCALE,
  hapticLight,
  hapticSelection,
  hapticSuccess,
  useReduceMotion,
} from '@/lib/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type HapticKind = 'none' | 'light' | 'selection' | 'success';

interface PressableScaleProps extends Omit<PressableProps, 'style' | 'children'> {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  haptic?: HapticKind;
}

/** Dip on press: quick in (~100ms), slower out (~160ms), scale 0.97. */
export function PressableScale({
  children,
  style,
  haptic = 'none',
  disabled,
  onPress,
  onPressIn,
  onPressOut,
  ...rest
}: PressableScaleProps) {
  const [pressed, setPressed] = useState(false);
  const reduced = useReduceMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
    opacity: opacity.get(),
  }));

  const settle = (down: boolean) => {
    if (reduced) {
      opacity.set(
        withTiming(down ? 0.8 : 1, {
          duration: down ? PRESS_IN_MS : PRESS_OUT_MS,
          reduceMotion: ReduceMotion.System,
        }),
      );
      return;
    }
    scale.set(
      withTiming(down ? PRESS_SCALE : 1, {
        duration: down ? PRESS_IN_MS : PRESS_OUT_MS,
        easing: EASE_OUT,
        reduceMotion: ReduceMotion.System,
      }),
    );
  };

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPress={(event) => {
        if (haptic === 'light') hapticLight();
        if (haptic === 'selection') hapticSelection();
        if (haptic === 'success') hapticSuccess();
        onPress?.(event);
      }}
      onPressIn={(event) => {
        setPressed(true);
        settle(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        settle(false);
        onPressOut?.(event);
      }}
      pressRetentionOffset={16}
      style={[style, animated, pressed && disabled ? styles.disabled : null]}
    >
      {children}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  disabled: {
    opacity: 0.5,
  },
});
