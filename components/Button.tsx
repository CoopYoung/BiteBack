import { useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextStyle,
  ViewStyle,
} from 'react-native';
import { COLORS, THEME } from '@/constants/colors';
import { useReduceMotion } from '@/lib/motion';

interface ButtonProps {
  onPress: () => void;
  title: string;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  testID?: string;
  accessibilityLabel?: string;
}

export function Button({
  onPress,
  title,
  variant = 'primary',
  disabled = false,
  loading = false,
  style,
  textStyle,
  testID,
  accessibilityLabel,
}: ButtonProps) {
  const reduceMotion = useReduceMotion();
  const scale = useRef(new Animated.Value(1)).current;

  const variantStyle =
    variant === 'primary'
      ? styles.buttonPrimary
      : variant === 'danger'
        ? styles.buttonDanger
        : variant === 'ghost'
          ? styles.buttonGhost
          : styles.buttonSecondary;

  const textVariantStyle =
    variant === 'primary'
      ? styles.textPrimary
      : variant === 'danger'
        ? styles.textDanger
        : variant === 'ghost'
          ? styles.textGhost
          : styles.textSecondary;

  const animateTo = (value: number) => {
    if (reduceMotion) return;
    Animated.timing(scale, {
      toValue: value,
      duration: 80,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading }}
      onPressIn={() => animateTo(0.98)}
      onPressOut={() => animateTo(1)}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.button,
            variantStyle,
            (disabled || loading) && styles.buttonDisabled,
            pressed && !disabled ? styles.pressed : null,
            { transform: [{ scale }] },
            style,
          ]}
        >
          {loading ? (
            <ActivityIndicator color={variant === 'primary' ? COLORS.onAccent : COLORS.white} />
          ) : (
            <Text style={[styles.text, textVariantStyle, textStyle]}>{title}</Text>
          )}
        </Animated.View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: THEME.minTouch,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPrimary: {
    backgroundColor: COLORS.primary,
  },
  buttonSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.hairline,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
  },
  buttonDanger: {
    backgroundColor: COLORS.danger,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.88,
  },
  text: {
    fontWeight: THEME.weight.semibold,
    fontSize: THEME.fonts.base,
  },
  textPrimary: {
    color: COLORS.onAccent,
  },
  textSecondary: {
    color: COLORS.white,
  },
  textGhost: {
    color: COLORS.link,
  },
  textDanger: {
    color: COLORS.white,
  },
});
