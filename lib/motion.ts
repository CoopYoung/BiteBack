import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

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
