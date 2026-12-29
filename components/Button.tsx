import { Pressable, Text, StyleSheet, ViewStyle, TextStyle, ActivityIndicator } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface ButtonProps {
  onPress: () => void;
  title: string;
  variant?: 'primary' | 'secondary' | 'danger';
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
  const variantStyle = variant === 'primary'
    ? styles.buttonPrimary
    : variant === 'danger'
    ? styles.buttonDanger
    : styles.buttonSecondary;

  const textVariantStyle = variant === 'primary'
    ? styles.textPrimary
    : variant === 'danger'
    ? styles.textDanger
    : styles.textSecondary;

  return (
    <Pressable
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        variantStyle,
        (disabled || loading) && styles.buttonDisabled,
        pressed && !disabled ? styles.pressed : null,
        style,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? COLORS.dark : COLORS.white} />
      ) : (
        <Text
          style={[
            styles.text,
            textVariantStyle,
            textStyle,
          ]}
        >
          {title}
        </Text>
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
    borderColor: COLORS.gray500,
  },
  buttonDanger: {
    backgroundColor: COLORS.danger,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.85,
  },
  text: {
    fontWeight: '600',
    fontSize: THEME.fonts.base,
  },
  textPrimary: {
    color: COLORS.dark,
  },
  textSecondary: {
    color: COLORS.white,
  },
  textDanger: {
    color: COLORS.white,
  },
});
