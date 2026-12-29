import { useEffect } from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { DIGIT_MS, EASE_OUT, isTestEnv, useReduceMotion } from '@/lib/motion';

interface RollingDigitsProps {
  text: string;
  testID?: string;
  style?: StyleProp<TextStyle>;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function RollingDigit({ char, style }: { char: string; style?: StyleProp<TextStyle> }) {
  const reduceMotion = useReduceMotion();
  const isDigit = DIGITS.includes(char);
  const index = isDigit ? Number(char) : 0;
  const offset = useSharedValue(index);

  useEffect(() => {
    if (!isDigit) return;
    if (reduceMotion) {
      offset.set(index);
      return;
    }
    offset.set(withTiming(index, { duration: DIGIT_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.System }));
  }, [index, isDigit, offset, reduceMotion]);

  const drumStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -offset.get() * 44 }],
  }));

  if (!isDigit) {
    return <Text style={style}>{char}</Text>;
  }

  return (
    <View style={styles.slot}>
      <Animated.View style={drumStyle}>
        {DIGITS.map((digit) => (
          <Text key={digit} style={[style, styles.digit]}>
            {digit}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

/** Rolling drum: only changed digits move. Full value stays in accessibility. */
export function RollingDigits({ text, testID, style }: RollingDigitsProps) {
  if (isTestEnv()) {
    return (
      <Text testID={testID} accessibilityLabel={text} style={style}>
        {text}
      </Text>
    );
  }

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={text}
      style={styles.row}
    >
      <Text style={styles.measure} accessibilityElementsHidden>
        {text}
      </Text>
      <View style={styles.visual} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {text.split('').map((char, index) => (
          <RollingDigit key={`${index}-${text.length}`} char={char} style={style} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    position: 'relative',
  },
  measure: {
    opacity: 0,
  },
  visual: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    alignItems: 'center',
  },
  slot: {
    height: 44,
    overflow: 'hidden',
  },
  digit: {
    height: 44,
    lineHeight: 44,
    fontVariant: ['tabular-nums'],
  },
});
