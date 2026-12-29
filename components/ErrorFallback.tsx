import { View, Text, StyleSheet, Pressable } from 'react-native';
import { COLORS, THEME } from '@/constants/colors';

interface ErrorFallbackProps {
  error: Error;
  onRetry: () => void;
  onGoHome: () => void;
}

/** Friendly crash screen. Raw error text is shown only in development. */
export function ErrorFallback({ error, onRetry, onGoHome }: ErrorFallbackProps) {
  return (
    <View style={styles.container} testID="error-fallback" accessibilityRole="alert">
      <Text style={styles.title}>Something went wrong</Text>
      <Text style={styles.body}>This screen hit a problem. You can try again or go home.</Text>
      {__DEV__ ? (
        <Text style={styles.detail} testID="error-fallback-detail">
          {error.message}
        </Text>
      ) : null}
      <Pressable
        onPress={onRetry}
        style={styles.primary}
        testID="error-try-again"
        accessibilityRole="button"
        accessibilityLabel="Try again"
      >
        <Text style={styles.primaryText}>Try again</Text>
      </Pressable>
      <Pressable
        onPress={onGoHome}
        style={styles.secondary}
        testID="error-go-home"
        accessibilityRole="button"
        accessibilityLabel="Go home"
      >
        <Text style={styles.secondaryText}>Go home</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.dark,
    alignItems: 'center',
    justifyContent: 'center',
    padding: THEME.spacing.lg,
    gap: THEME.spacing.md,
  },
  title: {
    color: COLORS.white,
    fontSize: THEME.fonts.xl,
    fontWeight: '700',
    textAlign: 'center',
  },
  body: {
    color: COLORS.gray400,
    fontSize: THEME.fonts.base,
    textAlign: 'center',
  },
  detail: {
    color: COLORS.warning,
    fontSize: THEME.fonts.small,
    textAlign: 'center',
  },
  primary: {
    backgroundColor: COLORS.primary,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    minWidth: 160,
    alignItems: 'center',
  },
  primaryText: {
    color: COLORS.dark,
    fontWeight: '600',
    fontSize: THEME.fonts.lg,
  },
  secondary: {
    backgroundColor: COLORS.gray800,
    borderWidth: 1,
    borderColor: COLORS.gray700,
    paddingVertical: THEME.spacing.md,
    paddingHorizontal: THEME.spacing.lg,
    borderRadius: THEME.borderRadius.md,
    minWidth: 160,
    alignItems: 'center',
  },
  secondaryText: {
    color: COLORS.white,
    fontWeight: '600',
    fontSize: THEME.fonts.lg,
  },
});
