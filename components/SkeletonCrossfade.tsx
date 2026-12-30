import { ReactNode, useEffect, useRef, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { EASE_OUT, REVEAL_MS, isTestEnv, useReduceMotion } from '@/lib/motion';

interface SkeletonCrossfadeProps {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Cross-fade a skeleton into loaded content. Opacity only, so the layout stays put. */
export function SkeletonCrossfade({
  loading,
  skeleton,
  children,
  style,
  contentStyle,
  testID = 'skeleton-crossfade',
}: SkeletonCrossfadeProps) {
  const reduceMotion = useReduceMotion();
  const skip = reduceMotion || isTestEnv();
  const [showSkeleton, setShowSkeleton] = useState(loading);
  const [showContent, setShowContent] = useState(!loading);
  const wasLoading = useRef(loading);
  const fills = Boolean(StyleSheet.flatten(style)?.flex);
  const skeletonOpacity = useSharedValue(loading ? 1 : 0);
  const contentOpacity = useSharedValue(loading ? 0 : 1);

  useEffect(() => {
    if (loading) {
      wasLoading.current = true;
      setShowSkeleton(true);
      setShowContent(false);
      skeletonOpacity.set(1);
      contentOpacity.set(0);
      return;
    }

    setShowContent(true);
    const transitioned = wasLoading.current;
    wasLoading.current = false;
    if (skip || !transitioned) {
      skeletonOpacity.set(0);
      contentOpacity.set(1);
      setShowSkeleton(false);
      return;
    }

    setShowSkeleton(true);
    skeletonOpacity.set(1);
    contentOpacity.set(0);
    skeletonOpacity.set(
      withTiming(0, { duration: REVEAL_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
    );
    contentOpacity.set(
      withTiming(1, { duration: REVEAL_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }),
    );
    const done = setTimeout(() => setShowSkeleton(false), REVEAL_MS);
    return () => clearTimeout(done);
  }, [contentOpacity, loading, skeletonOpacity, skip]);

  const skeletonStyle = useAnimatedStyle(() => ({ opacity: skeletonOpacity.get() }));
  const contentOpacityStyle = useAnimatedStyle(() => ({ opacity: contentOpacity.get() }));

  return (
    <View testID={testID} style={[styles.wrap, style]}>
      {showContent ? (
        <Animated.View style={[styles.content, fills && styles.fill, contentStyle, contentOpacityStyle]}>{children}</Animated.View>
      ) : null}
      {showSkeleton ? (
        <Animated.View
          pointerEvents={loading ? 'auto' : 'none'}
          accessibilityElementsHidden={!loading}
          importantForAccessibility={loading ? 'auto' : 'no-hide-descendants'}
          aria-hidden={!loading}
          style={[showContent ? styles.overlay : null, skeletonStyle]}
        >
          {skeleton}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'stretch',
    minHeight: 0,
  },
  content: {
    alignSelf: 'stretch',
  },
  fill: {
    flex: 1,
    minHeight: 0,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
  },
});
