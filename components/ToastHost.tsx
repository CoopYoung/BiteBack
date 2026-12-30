import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSegments } from 'expo-router';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { GlassSurface } from '@/components/GlassSurface';
import { Icon } from '@/components/Icon';
import { COLORS, TAB_BAR_BASE_HEIGHT, THEME } from '@/constants/colors';
import {
  EASE_OUT,
  TOAST_EXIT_MS,
  TOAST_HOLD_MS,
  TOAST_MS,
  isTestEnv,
  useReduceMotion,
} from '@/lib/motion';
import { dismissToast, subscribeToasts, type ToastKind, type ToastMessage } from '@/lib/toast';

const KIND_COLOR: Record<ToastKind, string> = {
  success: COLORS.success,
  error: COLORS.danger,
  info: COLORS.info,
};

function announce(toast: ToastMessage): void {
  const text = toast.body ? `${toast.title}. ${toast.body}` : toast.title;
  // Android and web announce through the live region below.
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
}

function ToastCard({ toast }: { toast: ToastMessage }) {
  const reduceMotion = useReduceMotion();
  const skip = reduceMotion || isTestEnv();
  const opacity = useSharedValue(skip ? 1 : 0);
  const rise = useSharedValue(skip ? 0 : 12);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    announce(toast);
  }, [toast]);

  useEffect(() => {
    if (skip) {
      opacity.set(1);
      rise.set(0);
      return;
    }
    opacity.set(withTiming(1, { duration: TOAST_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    rise.set(withTiming(0, { duration: TOAST_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
  }, [opacity, rise, skip]);

  useEffect(() => {
    const hold = setTimeout(() => setLeaving(true), TOAST_HOLD_MS);
    return () => clearTimeout(hold);
  }, [toast.id]);

  useEffect(() => {
    if (!leaving) return;
    if (skip) {
      dismissToast(toast.id);
      return;
    }
    opacity.set(withTiming(0, { duration: TOAST_EXIT_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    rise.set(withTiming(8, { duration: TOAST_EXIT_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
    const done = setTimeout(() => dismissToast(toast.id), TOAST_EXIT_MS);
    return () => clearTimeout(done);
  }, [leaving, opacity, rise, skip, toast.id]);

  const animated = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: rise.get() }],
  }));

  const live = toast.kind === 'error' ? 'assertive' : 'polite';

  return (
    <Animated.View style={animated}>
      <GlassSurface testID={`toast-${toast.kind}`} strong style={styles.card}>
        <View style={styles.row}>
          <View
            accessible
            accessibilityRole="alert"
            accessibilityLiveRegion={live}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            accessibilityLabel={toast.body ? `${toast.title}. ${toast.body}` : toast.title}
            style={styles.message}
          >
            <View style={[styles.dot, { backgroundColor: KIND_COLOR[toast.kind] }]} />
            <View style={styles.copy}>
              <Text style={styles.title}>{toast.title}</Text>
              {toast.body ? <Text style={styles.body}>{toast.body}</Text> : null}
            </View>
          </View>
          <Pressable
            testID={`toast-dismiss-${toast.id}`}
            onPress={() => setLeaving(true)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            style={styles.dismiss}
          >
            <Icon name="close" size={18} color={COLORS.gray300} />
          </Pressable>
        </View>
      </GlassSurface>
    </Animated.View>
  );
}

/** Stacked frosted toasts. Sits above the tab bar and never covers it. */
export function ToastHost() {
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const inTabs = segments[0] === '(tabs)';
  const bottom = (inTabs ? TAB_BAR_BASE_HEIGHT + insets.bottom : insets.bottom) + THEME.spacing.md;

  useEffect(() => subscribeToasts(setToasts), []);

  if (toasts.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={[styles.host, { bottom }]} testID="toast-host">
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: THEME.spacing.md,
    right: THEME.spacing.md,
    gap: THEME.spacing.sm,
    zIndex: 40,
  },
  card: {
    borderRadius: THEME.borderRadius.lg,
  },
  row: {
    minHeight: THEME.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  dot: {
    width: THEME.spacing.sm,
    height: THEME.spacing.sm,
    borderRadius: THEME.borderRadius.full,
  },
  copy: {
    flex: 1,
    gap: THEME.spacing.xs,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.base,
    fontWeight: THEME.weight.semibold,
  },
  body: {
    color: COLORS.textSecondary,
    fontSize: THEME.fonts.sm,
  },
  message: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  dismiss: {
    minWidth: THEME.minTouch,
    minHeight: THEME.minTouch,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
