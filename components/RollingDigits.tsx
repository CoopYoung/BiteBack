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
const DEFAULT_FONT_SIZE = 40;

function flattenedFontSize(style?: StyleProp<TextStyle>): number {
  const flat = StyleSheet.flatten(style);
  return typeof flat?.fontSize === 'number' ? flat.fontSize : DEFAULT_FONT_SIZE;
}

/** Slot height follows the type size so 1-, 2-, and 3-digit values stay optically centered. */
export function rollingDigitSlotHeight(style?: StyleProp<TextStyle>): number {
  return Math.ceil(flattenedFontSize(style) * 1.2);
}

function RollingDigit({
  char,
  style,
  slotHeight,
}: {
  char: string;
  style?: StyleProp<TextStyle>;
  slotHeight: number;
}) {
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
    transform: [{ translateY: -offset.get() * slotHeight }],
  }));

  if (!isDigit) {
    return (
      <Text style={[style, styles.glyph, { height: slotHeight, lineHeight: slotHeight }]}>
        {char}
      </Text>
    );
  }

  return (
    <View style={[styles.slot, { height: slotHeight }]}>
      <Animated.View style={drumStyle}>
        {DIGITS.map((digit) => (
          <Text
            key={digit}
            style={[style, styles.digit, { height: slotHeight, lineHeight: slotHeight }]}
          >
            {digit}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
}

/** Rolling drum: only changed digits move. The visible row sizes itself and stays centered. */
export function RollingDigits({ text, testID, style }: RollingDigitsProps) {
  const slotHeight = rollingDigitSlotHeight(style);
  const centeredStyle = [style, styles.glyph];

  if (isTestEnv()) {
    return (
      <Text
        testID={testID}
        accessibilityLabel={text}
        style={[centeredStyle, styles.testScore, { textAlign: 'center' }]}
      >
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
      <View
        testID={testID ? `${testID}-row` : undefined}
        style={styles.visual}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {text.split('').map((char, index) => (
          <RollingDigit
            key={`${index}-${text.length}`}
            char={char}
            style={centeredStyle}
            slotHeight={slotHeight}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  visual: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slot: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  glyph: {
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  testScore: {
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  digit: {
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    includeFontPadding: false,
    textAlignVertical: 'center',
    letterSpacing: 0,
  },
});
