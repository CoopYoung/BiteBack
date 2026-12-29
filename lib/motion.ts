import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { Easing } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { MOTION } from '@/constants/colors';

/** Strong ease-out for UI entrances and exits. */
export const EASE_OUT = Easing.bezier(...MOTION.easeOut);
/** Strong ease-in-out for on-screen movement. */
export const EASE_IN_OUT = Easing.bezier(...MOTION.easeInOut);
/** iOS sheet curve. */
export const EASE_SHEET = Easing.bezier(...MOTION.easeSheet);

export const PRESS_MS = MOTION.pressInMs;
export const PRESS_IN_MS = MOTION.pressInMs;
export const PRESS_OUT_MS = MOTION.pressOutMs;
export const PRESS_SCALE = MOTION.pressScale;
export const SEGMENT_MS = MOTION.segmentMs;
export const COUNT_UP_MS = MOTION.countUpMs;
export const DIAL_FILL_MS = MOTION.dialFillMs;
export const STAGGER_MS = MOTION.staggerMs;
export const STAGGER_CAP = MOTION.staggerCap;
export const SHEET_HEIGHT_FALLBACK = 420;
export const SHAKE_MS = MOTION.shakeMs;
export const DIGIT_MS = MOTION.digitMs;
export const REVEAL_MS = MOTION.revealMs;
export const TOAST_MS = MOTION.toastMs;
export const TOAST_EXIT_MS = MOTION.toastExitMs;
export const TOAST_HOLD_MS = MOTION.toastHoldMs;
export const ROW_MS = MOTION.rowMs;
export const TAB_MS = MOTION.tabMs;

export const SPRING_SETTLE = MOTION.springSettle;
export const SPRING_SNAP = MOTION.springSnap;
export const SPRING_SHEET = MOTION.springSheet;
export const SPRING_SEGMENT = MOTION.springSegment;
export const SPRING_SUCCESS = MOTION.springSuccess;
export const SPRING_TOGGLE = MOTION.springToggle;

const firstAppearance = new Set<string>();

/** True when the diner asked the system to reduce motion. */
export function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let mounted = true;
    const apply = (value: boolean) => {
      if (mounted) setReduceMotion(value);
    };

    if (typeof AccessibilityInfo.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled().then(apply).catch(() => undefined);
    }

    const subscription = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      apply,
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  return reduceMotion;
}

export function isTestEnv(): boolean {
  return typeof process !== 'undefined' && process.env.JEST_WORKER_ID != null;
}

/** First mount of a keyed surface. Later remounts skip the entrance. */
export function consumeFirstAppearance(key: string): boolean {
  if (isTestEnv()) return false;
  if (firstAppearance.has(key)) return false;
  firstAppearance.add(key);
  return true;
}

export function resetFirstAppearance(): void {
  firstAppearance.clear();
}

export function staggerDelay(index: number): number {
  const capped = Math.min(Math.max(0, index), STAGGER_CAP);
  if (capped === 0) return 0;
  // Gaps shrink so the group reads as a wave, not a metronome.
  return Math.round(STAGGER_MS * capped * (1 - capped * 0.06));
}

async function runHaptic(work: () => Promise<void>): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await work();
  } catch {
    // Haptics are optional feedback. The visual still stands alone.
  }
}

export function hapticLight(): void {
  void runHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
}

export function hapticSelection(): void {
  void runHaptic(() => Haptics.selectionAsync());
}

export function hapticSuccess(): void {
  void runHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

export function hapticError(): void {
  void runHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}

/** Where a flick would come to rest. Apple's exponential-decay form. */
export function project(velocity: number, decelerationRate = 0.998): number {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** The further past the edge, the less the element follows. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet';
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}
