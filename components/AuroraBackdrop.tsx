import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { AURORA, COLORS } from '@/constants/colors';
import { useReduceMotion } from '@/lib/motion';

interface AuroraBackdropProps {
  active?: boolean;
  testID?: string;
}

const DRIFT_MS = 14000;

/** Slow, low-contrast aurora. Pauses when inactive; static under reduce motion. */
export function AuroraBackdrop({ active = true, testID = 'aurora-backdrop' }: AuroraBackdropProps) {
  const reduceMotion = useReduceMotion();
  const drift = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion || !active) {
      cancelAnimation(drift);
      drift.set(0);
      return;
    }
    drift.set(
      withRepeat(
        withTiming(1, {
          duration: DRIFT_MS,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        true,
      ),
    );
    return () => cancelAnimation(drift);
  }, [active, drift, reduceMotion]);

  const tealStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: drift.get() * 18 }, { translateY: drift.get() * -10 }],
  }));
  const skyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: drift.get() * -14 }, { translateY: drift.get() * 12 }],
  }));

  return (
    <View pointerEvents="none" testID={testID} style={styles.wrap}>
      <Animated.View style={[styles.blob, styles.teal, tealStyle]}>
        <LinearGradient colors={[AURORA.teal, AURORA.fade]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View style={[styles.blob, styles.sky, skyStyle]}>
        <LinearGradient colors={[AURORA.sky, AURORA.fade]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <View style={[styles.blob, styles.amber]}>
        <LinearGradient colors={[AURORA.amber, AURORA.fade]} style={StyleSheet.absoluteFill} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.bg,
    overflow: 'hidden',
  },
  blob: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    opacity: 0.9,
  },
  teal: {
    top: -40,
    left: -60,
  },
  sky: {
    top: 80,
    right: -80,
  },
  amber: {
    bottom: 40,
    left: 40,
  },
});
