import { useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { PressableScale } from '@/components/PressableScale';
import { COLORS, THEME } from '@/constants/colors';
import { EASE_IN_OUT, SEGMENT_MS, SPRING_SEGMENT, hapticSelection, useReduceMotion } from '@/lib/motion';

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
  testID: string;
  accessibilityLabel?: string;
}

interface SegmentedControlProps<T extends string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (id: T) => void;
  testID?: string;
}

interface LayoutBox {
  x: number;
  width: number;
}

/** Sliding pill indicator. Measure once, then spring the pill on the UI thread. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  testID,
}: SegmentedControlProps<T>) {
  const reduceMotion = useReduceMotion();
  const [layouts, setLayouts] = useState<Partial<Record<T, LayoutBox>>>({});
  const x = useSharedValue(0);
  const w = useSharedValue(0);

  useEffect(() => {
    const box = layouts[value];
    if (!box) return;
    if (reduceMotion) {
      x.set(box.x);
      w.set(box.width);
      return;
    }
    x.set(withSpring(box.x, { ...SPRING_SEGMENT, reduceMotion: ReduceMotion.System }));
    w.set(withTiming(box.width, { duration: SEGMENT_MS, easing: EASE_IN_OUT, reduceMotion: ReduceMotion.System }));
  }, [layouts, reduceMotion, value, w, x]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
    width: w.get(),
  }));

  const handleLayout = (id: T) => (event: LayoutChangeEvent) => {
    const { x: nextX, width } = event.nativeEvent.layout;
    setLayouts((current) => {
      const prev = current[id];
      if (prev && prev.x === nextX && prev.width === width) return current;
      return { ...current, [id]: { x: nextX, width } };
    });
  };

  return (
    <View testID={testID} style={styles.track} accessibilityRole="tablist">
      <Animated.View pointerEvents="none" style={[styles.pill, pillStyle]} />
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <PressableScale
            key={option.id}
            testID={option.testID}
            haptic="selection"
            accessibilityRole="button"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected }}
            onLayout={handleLayout(option.id)}
            onPress={() => {
              if (option.id !== value) hapticSelection();
              onChange(option.id);
            }}
            style={styles.item}
          >
            <Text style={[styles.label, selected ? styles.labelOn : null]}>{option.label}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: COLORS.hairline,
    padding: THEME.spacing.xs,
    position: 'relative',
  },
  pill: {
    position: 'absolute',
    top: THEME.spacing.xs,
    bottom: THEME.spacing.xs,
    left: 0,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: COLORS.surfaceOverlay,
  },
  item: {
    flex: 1,
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: THEME.spacing.sm,
    zIndex: 1,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
    fontWeight: THEME.weight.medium,
  },
  labelOn: {
    color: COLORS.white,
    fontWeight: THEME.weight.semibold,
  },
});
