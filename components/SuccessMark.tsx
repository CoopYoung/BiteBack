import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import Animated, {
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { COLORS } from '@/constants/colors';
import { EASE_OUT, SPRING_SUCCESS, hapticSuccess, useReduceMotion } from '@/lib/motion';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const CHECK_LENGTH = 36;
const RING_LENGTH = 164;

interface SuccessMarkProps {
  visible: boolean;
  testID?: string;
}

/** Spinner morphs into a drawn check, then a small settle. Rare-tier only. */
export function SuccessMark({ visible, testID = 'success-mark' }: SuccessMarkProps) {
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(reduceMotion ? 1 : 0.92);
  const opacity = useSharedValue(visible ? 1 : 0);
  const spin = useSharedValue(reduceMotion ? 0 : 1);
  const dash = useSharedValue(reduceMotion ? 0 : CHECK_LENGTH);
  const sharp = useSharedValue(reduceMotion ? 1 : 0.72);

  useEffect(() => {
    if (!visible) {
      opacity.set(0);
      return;
    }
    hapticSuccess();
    opacity.set(withTiming(1, { duration: 160, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    if (reduceMotion) {
      scale.set(1);
      dash.set(0);
      spin.set(0);
      sharp.set(1);
      return;
    }
    scale.set(0.92);
    dash.set(CHECK_LENGTH);
    spin.set(1);
    sharp.set(0.72);
    spin.set(withTiming(0, { duration: 220, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    dash.set(
      withDelay(160, withTiming(0, { duration: 240, easing: EASE_OUT, reduceMotion: ReduceMotion.System })),
    );
    sharp.set(withDelay(200, withTiming(1, { duration: 180, easing: EASE_OUT, reduceMotion: ReduceMotion.System })));
    scale.set(withDelay(180, withSpring(1, { ...SPRING_SUCCESS, reduceMotion: ReduceMotion.System })));
  }, [dash, opacity, reduceMotion, scale, sharp, spin, visible]);

  const wrapStyle = useAnimatedStyle(() => ({
    opacity: opacity.get() * sharp.get(),
    transform: [{ scale: scale.get() }],
  }));
  const pathProps = useAnimatedProps(() => ({
    strokeDashoffset: dash.get(),
  }));
  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_LENGTH * (1 - spin.get()),
    opacity: spin.get(),
  }));

  if (!visible) return null;

  return (
    <Animated.View testID={testID} style={[styles.wrap, wrapStyle]} pointerEvents="none">
      <View style={styles.badge}>
        <Svg width={56} height={56}>
          <AnimatedCircle
            cx={28}
            cy={28}
            r={26}
            stroke={COLORS.primary}
            strokeWidth={2}
            fill="none"
            strokeDasharray={`${RING_LENGTH * 0.28} ${RING_LENGTH}`}
            animatedProps={ringProps}
          />
          <Circle cx={28} cy={28} r={26} stroke={COLORS.primary} strokeWidth={2} fill="none" opacity={0.35} />
          <AnimatedPath
            d="M16 29 L24 37 L40 19"
            stroke={COLORS.primary}
            strokeWidth={3}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={`${CHECK_LENGTH} ${CHECK_LENGTH}`}
            animatedProps={pathProps}
          />
        </Svg>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surfaceRaised,
  },
});
