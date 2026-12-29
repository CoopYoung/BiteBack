import { useEffect, useState } from 'react';
import { StyleProp, TextStyle } from 'react-native';
import { RollingDigits } from '@/components/RollingDigits';
import {
  ReduceMotion,
  useAnimatedReaction,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { COUNT_UP_MS, EASE_OUT, consumeFirstAppearance, isTestEnv, useReduceMotion } from '@/lib/motion';

interface CountUpProps {
  value: number;
  format?: (value: number) => string;
  testID?: string;
  style?: StyleProp<TextStyle>;
  appearanceKey?: string;
}

function defaultFormat(value: number): string {
  return String(Math.round(value));
}

/** Hero number ticker. Counts up once with a long ease-out; later values snap. */
export function CountUp({
  value,
  format = defaultFormat,
  testID,
  style,
  appearanceKey,
}: CountUpProps) {
  const reduceMotion = useReduceMotion();
  const skip = reduceMotion || isTestEnv();
  const play = appearanceKey ? consumeFirstAppearance(appearanceKey) : !skip;
  const [shown, setShown] = useState(skip || !play ? value : 0);
  const progress = useSharedValue(skip || !play ? value : 0);

  useEffect(() => {
    if (skip || !play) {
      progress.set(value);
      setShown(value);
      return;
    }
    progress.set(0);
    setShown(0);
    progress.set(
      withTiming(value, {
        duration: COUNT_UP_MS,
        easing: EASE_OUT,
        reduceMotion: ReduceMotion.System,
      }),
    );
  }, [play, progress, skip, value]);

  useAnimatedReaction(
    () => progress.get(),
    (current, previous) => {
      if (current === previous) return;
      scheduleOnRN(setShown, current);
    },
    [progress],
  );

  return <RollingDigits testID={testID} text={format(shown)} style={style} />;
}
