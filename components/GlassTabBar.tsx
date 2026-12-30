import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useLinkBuilder } from '@react-navigation/native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { GlassTabBarBackground } from '@/components/GlassTabBarBackground';
import { COLORS, THEME } from '@/constants/colors';
import { EASE_IN_OUT, TAB_MS, hapticSelection, useReduceMotion } from '@/lib/motion';

interface LayoutBox {
  x: number;
  width: number;
}

interface GlassTabBarProps extends BottomTabBarProps {
  height: number;
}

const VISIBLE_TABS = new Set(['index', 'scan', 'leaderboard', 'map', 'profile']);

function isHiddenTab(
  routeName: string,
  options: BottomTabBarProps['descriptors'][string]['options'],
): boolean {
  if (!VISIBLE_TABS.has(routeName)) return true;
  if ((options as { href?: string | null }).href === null) return true;
  const itemStyle = options.tabBarItemStyle as { display?: string } | undefined;
  return itemStyle?.display === 'none';
}

/** Glass tab bar with a sliding active mark. Scene content still switches instantly. */
export function GlassTabBar({ state, descriptors, navigation, height }: GlassTabBarProps) {
  const { buildHref } = useLinkBuilder();
  const reduceMotion = useReduceMotion();
  const [layouts, setLayouts] = useState<Record<string, LayoutBox>>({});
  const x = useSharedValue(0);
  const w = useSharedValue(16);
  const opacity = useSharedValue(0);
  const positioned = useRef(false);

  const visibleRoutes = useMemo(
    () =>
      state.routes.filter(
        (route) => !isHiddenTab(route.name, descriptors[route.key]?.options ?? {}),
      ),
    [descriptors, state.routes],
  );
  const focusedKey = state.routes[state.index]?.key;
  const focusedVisible = visibleRoutes.some((route) => route.key === focusedKey);

  useEffect(() => {
    if (!focusedVisible || !focusedKey) {
      opacity.set(0);
      return;
    }
    const box = layouts[focusedKey];
    if (!box) return;
    const nextX = box.x + (box.width - 16) / 2;
    opacity.set(1);
    if (reduceMotion || !positioned.current) {
      positioned.current = true;
      x.set(nextX);
      w.set(16);
      return;
    }
    x.set(withTiming(nextX, { duration: TAB_MS, easing: EASE_IN_OUT, reduceMotion: ReduceMotion.System }));
    w.set(withTiming(16, { duration: TAB_MS, easing: EASE_IN_OUT, reduceMotion: ReduceMotion.System }));
  }, [focusedKey, focusedVisible, layouts, opacity, reduceMotion, w, x]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    width: w.get(),
    transform: [{ translateX: x.get() }],
  }));

  const handleLayout = (key: string) => (event: LayoutChangeEvent) => {
    const { x: nextX, width } = event.nativeEvent.layout;
    setLayouts((current) => {
      const prev = current[key];
      if (prev && prev.x === nextX && prev.width === width) return current;
      return { ...current, [key]: { x: nextX, width } };
    });
  };

  return (
    <View style={[styles.bar, { height, paddingBottom: Math.max(height - 72, 6) }]}>
      <GlassTabBarBackground />
      {focusedVisible ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          testID="tab-bar-indicator"
          style={[styles.indicator, indicatorStyle]}
        />
      ) : null}
      <View style={styles.row} accessibilityRole="tablist">
        {visibleRoutes.map((route) => {
          const options = descriptors[route.key]?.options ?? {};
          const focused = route.key === focusedKey;
          const color = focused ? COLORS.white : COLORS.gray500;
          const label = typeof options.title === 'string' ? options.title : route.name;
          const accessibilityLabel = options.tabBarAccessibilityLabel ?? label;
          const href = Platform.OS === 'web' ? buildHref(route.name, route.params) : undefined;
          return (
            <Pressable
              key={route.key}
              testID={options.tabBarButtonTestID}
              accessibilityRole={Platform.OS === 'ios' ? 'button' : 'tab'}
              accessibilityState={{ selected: focused }}
              aria-selected={focused}
              accessibilityLabel={accessibilityLabel}
              {...(href ? { href } : {})}
              onLayout={handleLayout(route.key)}
              onPress={(pressEvent) => {
                if (Platform.OS === 'web') {
                  const mouse = pressEvent as typeof pressEvent & {
                    metaKey?: boolean;
                    altKey?: boolean;
                    ctrlKey?: boolean;
                    shiftKey?: boolean;
                    button?: number;
                    preventDefault?: () => void;
                  };
                  if (
                    mouse.metaKey ||
                    mouse.altKey ||
                    mouse.ctrlKey ||
                    mouse.shiftKey ||
                    (mouse.button != null && mouse.button !== 0)
                  ) {
                    return;
                  }
                  mouse.preventDefault?.();
                }
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (!focused && !event.defaultPrevented) {
                  hapticSelection();
                  navigation.navigate(route.name, route.params);
                }
              }}
              onLongPress={() => {
                navigation.emit({ type: 'tabLongPress', target: route.key });
              }}
              style={styles.item}
            >
              {options.tabBarIcon?.({ focused, color, size: 24 })}
              <View style={styles.tabItem}>
                <View style={styles.indicatorSlot} />
                <Text
                  testID={`tab-label-${label.toLowerCase()}`}
                  numberOfLines={1}
                  style={[styles.tabLabel, { color }]}
                >
                  {label}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: 6,
    elevation: 0,
    backgroundColor: 'transparent',
    overflow: 'hidden',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  item: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'flex-start',
    minHeight: THEME.minTouch,
    paddingTop: THEME.spacing.xs,
  },
  tabItem: {
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: THEME.spacing.xs,
  },
  indicatorSlot: {
    width: 16,
    height: 2,
  },
  indicator: {
    position: 'absolute',
    top: 34,
    left: 0,
    height: 2,
    borderRadius: 1,
    backgroundColor: COLORS.white,
  },
  tabLabel: {
    fontSize: 11,
    lineHeight: 14,
    marginBottom: 4,
    textAlign: 'center',
    alignSelf: 'stretch',
    fontWeight: THEME.weight.medium,
  },
});
